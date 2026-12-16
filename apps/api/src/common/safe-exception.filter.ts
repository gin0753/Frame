import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { randomUUID } from 'node:crypto';
import { apiErrorSchema } from '@frame/contracts';
import {
  CatalogUnavailableException,
  MovieNotFoundException,
} from './catalog-unavailable.exception';
import { PasswordChangeException } from '../auth/password-change.exception';
import { AuthUnavailableException } from '../auth/auth-unavailable.exception';
import {
  EmailActionException,
  EmailVerificationRequiredException,
  RegistrationConflictException,
} from '../auth/email-action.exception';
export function safeError(error: unknown) {
  const status = error instanceof HttpException ? error.getStatus() : 500;
  return { statusCode: status, message: STATUS_CODES[status] ?? 'Error' };
}
const errorCodes: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
};
@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const body = safeError(error);
    const requestId = `req_${randomUUID()}`;
    if (error instanceof AuthUnavailableException) {
      console.warn(
        JSON.stringify({
          event: 'auth_unavailable_request',
          requestId,
          operation: error.operation,
          reason: error.reason,
          ...(error.databaseCode ? { code: error.databaseCode } : {}),
        }),
      );
    }
    if (
      error instanceof CatalogUnavailableException &&
      error.reason &&
      error.reason !== 'cancelled' &&
      error.reason !== 'coordination_cancelled'
    ) {
      console.warn(
        JSON.stringify({
          event: 'catalog_unavailable_request',
          requestId,
          status: body.statusCode,
          reason: error.reason,
        }),
      );
    }
    const request = host.switchToHttp().getRequest<Request>();
    // Express accepts case and trailing-slash aliases; use the registered route.
    const path =
      typeof request.route?.path === 'string'
        ? request.route.path
        : request.path.toLowerCase().replace(/\/+$/, '');
    const privateRoute =
      path === '/api/v1/me' ||
      path.startsWith('/api/v1/me/') ||
      path.startsWith('/api/v1/auth/');
    host
      .switchToHttp()
      .getResponse<Response>()
      .set('Cache-Control', privateRoute ? 'private, no-store' : 'no-store')
      .set('X-Request-Id', requestId)
      .status(body.statusCode)
      .json(
        apiErrorSchema.parse({
          error: {
            code:
              error instanceof EmailActionException ||
              error instanceof EmailVerificationRequiredException ||
              error instanceof RegistrationConflictException
                ? error.code
                : error instanceof PasswordChangeException
                  ? error.code
                  : error instanceof CatalogUnavailableException
                    ? 'CATALOG_UNAVAILABLE'
                    : error instanceof MovieNotFoundException
                      ? 'MOVIE_NOT_FOUND'
                      : (errorCodes[body.statusCode] ?? 'HTTP_ERROR'),
            message: body.message,
            requestId,
          },
        }),
      );
  }
}
