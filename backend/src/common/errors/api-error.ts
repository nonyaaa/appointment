import { HttpException } from '@nestjs/common';

/**
 * Application error with a stable machine-readable code and optional details.
 * The global exception filter renders it as:
 * { "error": { "code", "message", "details", "requestId" } }
 */
export class ApiError extends HttpException {
  readonly code: string;
  readonly apiMessage: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super({ code, message, ...(details !== undefined ? { details } : {}) }, status);
    this.code = code;
    this.apiMessage = message;
    this.details = details;
  }
}
