import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
export class RegistrationConflictException extends ConflictException {
  readonly code = 'EMAIL_ALREADY_REGISTERED';
}
export class EmailActionException extends BadRequestException {
  readonly code = 'INVALID_EMAIL_ACTION';
}
export class EmailVerificationRequiredException extends ForbiddenException {
  readonly code = 'EMAIL_VERIFICATION_REQUIRED';
}
