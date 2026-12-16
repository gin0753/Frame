import { ServiceUnavailableException } from '@nestjs/common';

/** Only allowlisted diagnostic classifications, never the underlying error. */
export class AuthUnavailableException extends ServiceUnavailableException {
  constructor(
    readonly operation: string,
    readonly reason: string,
    readonly databaseCode?: string,
  ) {
    super();
  }
}
