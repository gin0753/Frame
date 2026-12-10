import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  authResponseSchema,
  registrationResponseSchema,
  loginRequestSchema,
  logoutRequestSchema,
  registerRequestSchema,
  type LoginRequest,
  type RegisterRequest,
} from '@frame/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthConfig } from './auth.config';
import { setSessionCookie } from './session-cookie';
import { AuthService } from './auth.service';
import { AUTH_THROTTLE, MutationGuard } from './mutation.guard';
import {
  SessionGuard,
  sessionCookie,
  type AuthenticatedRequest,
} from './session.guard';

import { EmailActionService } from './email-action.service';
@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthConfig) private readonly config: AuthConfig,
    @Inject(EmailActionService) private readonly email: EmailActionService,
  ) {}
  @Post('auth/register')
  @SetMetadata(AUTH_THROTTLE, 'register')
  @UseGuards(MutationGuard)
  @Header('Cache-Control', 'private, no-store')
  async register(
    @Body(new ZodValidationPipe(registerRequestSchema)) input: RegisterRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (this.email.delivery.available)
      return registrationResponseSchema.parse(await this.email.register(input));
    const result = await this.auth.register(input);
    const body = authResponseSchema.parse({ user: result.user });
    setSessionCookie(response, this.config, result.token);
    return body;
  }
  @Post('auth/login')
  @SetMetadata(AUTH_THROTTLE, 'login')
  @HttpCode(200)
  @UseGuards(MutationGuard)
  @Header('Cache-Control', 'private, no-store')
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) input: LoginRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(input);
    const body = authResponseSchema.parse({ user: result.user });
    setSessionCookie(response, this.config, result.token);
    return body;
  }
  @Post('auth/logout')
  @HttpCode(204)
  @UseGuards(MutationGuard)
  @Header('Cache-Control', 'private, no-store')
  async logout(
    @Body(new ZodValidationPipe(logoutRequestSchema))
    _input: Record<string, never>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(sessionCookie(request, this.config.cookie));
    response.clearCookie(this.config.cookie, {
      httpOnly: true,
      secure: this.config.secure,
      sameSite: 'lax',
      path: '/',
    });
  }
  @Get('me')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  me(@Req() request: AuthenticatedRequest) {
    return authResponseSchema.parse({ user: request.frameUser });
  }
}
