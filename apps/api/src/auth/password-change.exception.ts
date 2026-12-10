import { BadRequestException } from '@nestjs/common';

export class PasswordChangeException extends BadRequestException {
  constructor(
    readonly code: 'INVALID_CURRENT_PASSWORD' | 'PASSWORD_UNCHANGED',
  ) {
    super();
  }
}
