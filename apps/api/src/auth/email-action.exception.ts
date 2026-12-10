import { BadRequestException, ForbiddenException } from '@nestjs/common';
export class EmailActionException extends BadRequestException {
  readonly code = 'INVALID_EMAIL_ACTION';
}
export class EmailVerificationRequiredException extends ForbiddenException {
  readonly code = 'EMAIL_VERIFICATION_REQUIRED';
}
