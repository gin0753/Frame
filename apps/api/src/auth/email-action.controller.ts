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
} from '@nestjs/common';
import {
  emailAddressRequestSchema,
  emailActionRequestSchema,
  type EmailAddressRequest,
  type EmailActionRequest,
} from '@frame/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { EmailActionService } from './email-action.service';
import { MutationGuard, AUTH_THROTTLE } from './mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from './session.guard';

@Controller()
export class EmailActionController {
  constructor(
    @Inject(EmailActionService) private readonly actions: EmailActionService,
  ) {}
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
  resend(
    @Body(new ZodValidationPipe(emailAddressRequestSchema))
    input: EmailAddressRequest,
  ) {
    return this.actions.request(input.email, 'verify');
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
  @HttpCode(204)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  verify(
    @Body(new ZodValidationPipe(emailActionRequestSchema))
    input: EmailActionRequest,
  ) {
    return this.actions.consume(input.token, 'verify', input.password);
  }
  @Post('auth/password/reset')
  @HttpCode(204)
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'email-consume')
  @Header('Cache-Control', 'private, no-store')
  reset(
    @Body(new ZodValidationPipe(emailActionRequestSchema))
    input: EmailActionRequest,
  ) {
    return this.actions.consume(input.token, 'reset', input.password);
  }
}
