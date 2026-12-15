import { HttpException, NotFoundException } from '@nestjs/common';

export class MovieNotFoundException extends NotFoundException {}

export type CatalogFailureReason =
  | 'deadline'
  | 'cancelled'
  | 'invalid_response'
  | 'coordination_capacity'
  | 'coordination_timeout'
  | 'coordination_cancelled'
  | 'coordination_shutdown'
  | 'provider_configuration'
  | 'provider_authentication'
  | 'provider_timeout'
  | 'provider_cancelled'
  | 'provider_network'
  | 'provider_upstream'
  | 'provider_not_found'
  | 'provider_unexpected_response'
  | 'candidate_limit'
  | 'metadata_unavailable';

export class CatalogUnavailableException extends HttpException {
  constructor(
    status: 502 | 503,
    readonly reason?: CatalogFailureReason,
  ) {
    super('Catalog unavailable', status);
  }
}
