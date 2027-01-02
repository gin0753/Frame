import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  SetMetadata,
  UseGuards,
  UnauthorizedException,
  Res,
} from '@nestjs/common';
import {
  emailAddressRequestSchema,
  emailActionRequestSchema,
  type EmailAddressRequest,
  type EmailActionRequest,
  userContracts,
  emailVerificationResponseSchema,
  registrationReferenceSchema,
  registrationProofSchema,
  registrationCompletionSchema,
  registrationResendSchema,
  registrationStatusSchema,
  registrationCompletedSchema,
} from '@frame/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { EmailActionService } from './email-action.service';
import { MutationGuard, AUTH_THROTTLE } from './mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from './session.guard';
import type { Request, Response } from 'express';
import { AuthConfig } from './auth.config';
import { setSessionCookie } from './session-cookie';
import {
  ensureRegistrationBrowser,
  registrationBrowser,
  setRegistrationBrowser,
} from './registration-cookie';

@Controller()
export class EmailActionController {
  constructor(
    @Inject(EmailActionService) private readonly actions: EmailActionService,
    @Inject(AuthConfig) private readonly config: AuthConfig,
  ) {}
  @Post('auth/registration/status')
  @HttpCode(200)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-status')
  @Header('Cache-Control', 'private, no-store')
  async registrationStatus(
    @Body(new ZodValidationPipe(registrationReferenceSchema))
    input: { transaction: string },
    @Req() request: Request,
  ) {
    return registrationStatusSchema.parse(
      await this.actions.registrationStatus(
        input.transaction,
        registrationBrowser(request, this.config),
      ),
    );
  }
  @Post('auth/registration/verify')
  @HttpCode(200)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  async registrationVerify(
    @Body(new ZodValidationPipe(registrationProofSchema))
    input: { token: string },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const browser = ensureRegistrationBrowser(request, this.config);
    const body = registrationStatusSchema.parse(
      await this.actions.verifyRegistration(input.token, browser),
    );
    setRegistrationBrowser(response, this.config, browser);
    return body;
  }
  @Post('auth/registration/complete')
  @HttpCode(200)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  async registrationComplete(
    @Body(new ZodValidationPipe(registrationCompletionSchema))
    input: { transaction: string; password: string },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.actions.completeRegistration(
      input.transaction,
      registrationBrowser(request, this.config),
      input.password,
    );
    const body = registrationCompletedSchema.parse({
      user: result.user,
      next: result.next,
    });
    setSessionCookie(response, this.config, result.token);
    return body;
  }
  @Post('me/deletion-challenge')
  @HttpCode(204)
  @UseGuards(SessionGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'password-change')
  @Header('Cache-Control', 'private, no-store')
  async deletionChallenge(
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(userContracts.deletionChallenge.request))
    input: Record<string, never>,
  ) {
    void input;
    if (request.get('x-frame-user') !== request.frameUser!.id)
      throw new UnauthorizedException();
    await this.actions.requestDeletion(
      request.frameUser!.id,
      request.frameSessionId!,
    );
  }
  @Get('auth/email/availability')
  @Header('Cache-Control', 'private, no-store')
  availability() {
    return { available: this.actions.delivery.available };
  }
  @Get('me/email')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest) {
    return this.actions.status(request.frameUser!.id);
  }
  @Post('auth/email/resend')
  @HttpCode(202)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-verify')
  @Header('Cache-Control', 'private, no-store')
  async resend(
    @Body(new ZodValidationPipe(registrationResendSchema))
    input: EmailAddressRequest & { next?: string },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const browser = ensureRegistrationBrowser(request, this.config);
    const body = await this.actions.resendRegistration(
      input.email,
      browser,
      input.next ?? '/',
    );
    setRegistrationBrowser(response, this.config, browser);
    return body;
  }
  @Post('auth/password/forgot')
  @HttpCode(202)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-reset')
  @Header('Cache-Control', 'private, no-store')
  forgot(
    @Body(new ZodValidationPipe(emailAddressRequestSchema))
    input: EmailAddressRequest,
  ) {
    return this.actions.request(input.email, 'reset');
  }
  @Post('auth/email/verify')
  @HttpCode(200)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  async verify(
    @Body(new ZodValidationPipe(emailActionRequestSchema))
    input: EmailActionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.actions.consume(
      input.token,
      'verify',
      input.password,
    );
    if (!result)
      return emailVerificationResponseSchema.parse({ status: 'verified' });
    const body = emailVerificationResponseSchema.parse({
      status: 'registered',
      user: result.user,
    });
    setSessionCookie(response, this.config, result.token);
    return body;
  }
  @Post('auth/password/reset')
  @HttpCode(204)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  async reset(
    @Body(new ZodValidationPipe(emailActionRequestSchema))
    input: EmailActionRequest,
  ) {
    await this.actions.consume(input.token, 'reset', input.password);
  }
}
