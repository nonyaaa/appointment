import { Injectable, type LoggerService } from '@nestjs/common';
import type { Logger } from 'pino';

function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Error) {
    return value.message;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Adapts the Nest LoggerService interface to the shared pino logger. */
@Injectable()
export class AppLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('info', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    if (message instanceof Error) {
      const context = optionalParams.find((value): value is string => typeof value === 'string');
      this.logger.error({ err: message, ...(context ? { context } : {}) }, message.message);
      return;
    }
    this.write('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('trace', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write('fatal', message, optionalParams);
  }

  private write(level: 'info' | 'error' | 'warn' | 'debug' | 'trace' | 'fatal', message: unknown, params: unknown[]): void {
    const context = [...params].reverse().find((value): value is string => typeof value === 'string');
    const text = safeStringify(message);
    if (context) {
      this.logger[level]({ context }, text);
    } else {
      this.logger[level](text);
    }
  }
}
