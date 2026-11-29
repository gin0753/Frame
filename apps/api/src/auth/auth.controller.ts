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
  loginRequestSchema,
  logoutRequestSchema,
  registerRequestSchema,
  type LoginRequest,
  type RegisterRequest,
} from '@frame/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthConfig } from './auth.config';
import { AuthService } from './auth.service';
import { AUTH_THROTTLE, MutationGuard } from './mutation.guard';
import {
  SessionGuard,
  sessionCookie,
  type AuthenticatedRequest,
} from './session.guard';

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthConfig) private readonly config: AuthConfig,
  ) {}
  private cookie(response: Response, token: string) {
    response.cookie(this.config.cookie, token, {
      httpOnly: true,
      secure: this.config.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
  @Post('auth/register')
  @SetMetadata(AUTH_THROTTLE, 'register')
  @UseGuards(MutationGuard)
  @Header('Cache-Control', 'private, no-store')
  async register(
    @Body(new ZodValidationPipe(registerRequestSchema)) input: RegisterRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.register(input);
    const body = authResponseSchema.parse({ user: result.user });
    this.cookie(response, result.token);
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
    this.cookie(response, result.token);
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
