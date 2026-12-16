import {
  Body,
  Controller,
  Delete,
  Header,
  HttpCode,
  Post,
  Res,
  Inject,
  Patch,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  authResponseSchema,
  changePasswordRequestSchema,
  type ChangePasswordRequest,
  updateProfileRequestSchema,
  type UpdateProfileRequest,
  deleteAccountRequestSchema,
  type DeleteAccountRequest,
} from '@frame/contracts';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import { UnauthorizedException } from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { AuthConfig } from '../auth/auth.config';
import { UsersService } from './users.service';

@Controller('me')
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthConfig) private readonly config: AuthConfig,
  ) {}

  @Delete()
  @HttpCode(204)
  @UseGuards(SessionGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'password-change')
  @Header('Cache-Control', 'private, no-store')
  async deleteAccount(
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(deleteAccountRequestSchema))
    input: DeleteAccountRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (request.get('x-frame-user') !== request.frameUser!.id)
      throw new UnauthorizedException();
    if (input.method === 'password')
      await this.auth.deletePasswordAccount(
        request.frameUser!.id,
        request.frameSessionId!,
        input.password,
      );
    else
      await this.auth.deleteEmailAccount(
        request.frameUser!.id,
        request.frameSessionId!,
        input.code,
      );
    response.clearCookie(this.config.cookie, {
      httpOnly: true,
      secure: this.config.secure,
      sameSite: 'lax',
      path: '/',
    });
  }

  @Post('password')
  @HttpCode(204)
  @UseGuards(SessionGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'password-change')
  @Header('Cache-Control', 'private, no-store')
  async changePassword(
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(changePasswordRequestSchema))
    input: ChangePasswordRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.changePassword(
      request.frameUser!.id,
      request.frameSessionId!,
      input,
    );
    response.clearCookie(this.config.cookie, {
      httpOnly: true,
      secure: this.config.secure,
      sameSite: 'lax',
      path: '/',
    });
  }

  @Patch()
  @UseGuards(SessionGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'profile')
  @Header('Cache-Control', 'private, no-store')
  async updateProfile(
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateProfileRequestSchema))
    input: UpdateProfileRequest,
  ) {
    return authResponseSchema.parse({
      user: await this.users.updateProfile(request.frameUser!.id, input),
    });
  }
}
