import { Catch, HttpException, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { ApiError } from './api-error.js';
import type { RequestWithContext } from '../http/request-context.js';
import type { AppLogger } from '../logging/app-logger.service.js';

const FALLBACK_BY_STATUS: Record<number, { code: string; message: string }> = {
  400: { code: 'BAD_REQUEST', message: 'Bad request.' },
  401: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
  403: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action.' },
  404: { code: 'NOT_FOUND', message: 'Resource not found.' },
  409: { code: 'CONFLICT', message: 'The request conflicts with the current state.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported content type.' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithContext>();
    const requestId = request.requestId ?? 'unknown';

    if (response.headersSent) {
      return;
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred.';
    let details: unknown;

    if (exception instanceof ApiError) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.apiMessage;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const fallback = FALLBACK_BY_STATUS[status] ?? {
        code: status === HttpStatus.INTERNAL_SERVER_ERROR ? 'INTERNAL_ERROR' : 'HTTP_ERROR',
        message: status === HttpStatus.INTERNAL_SERVER_ERROR ? 'An unexpected error occurred.' : 'Request failed.',
      };
      code = fallback.code;
      message = fallback.message;
    } else {
      this.logger.error(exception instanceof Error ? exception : new Error('Non-error exception thrown'));
    }

    const error: { code: string; message: string; requestId: string; details?: unknown } = {
      code,
      message,
      requestId,
    };
    if (details !== undefined) {
      error.details = details;
    }

    response.status(status).json({ error });
  }
}
