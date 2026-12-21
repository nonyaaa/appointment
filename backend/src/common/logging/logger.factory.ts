import pino, { type Logger } from 'pino';
import type { AppConfig } from '../../config/configuration.js';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'req.headers["x-management-token"]',
  'res.headers["set-cookie"]',
  'managementToken',
  'managementTokenHash',
  '*.managementToken',
  '*.managementTokenHash',
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'csrfToken',
  'tokenHash',
  '*.password',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.csrfToken',
  '*.tokenHash',
];

export function createAppLogger(config: AppConfig): Logger {
  const options: pino.LoggerOptions = {
    level: config.logLevel,
    base: { service: 'slotwise-api', env: config.nodeEnv },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  if (config.nodeEnv === 'development' && process.stdout.isTTY) {
    options.transport = {
      target: 'pino-pretty',
      options: { colorize: true, singleLine: true, translateTime: 'SYS:standard' },
    };
  }

  return pino(options);
}
