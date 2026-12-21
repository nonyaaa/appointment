import { Global, Module } from '@nestjs/common';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../../config/configuration.js';
import { AppLogger } from './app-logger.service.js';
import { createAppLogger } from './logger.factory.js';

export const APP_LOGGER_PINO = Symbol('APP_LOGGER_PINO');

@Global()
@Module({
  providers: [
    {
      provide: APP_LOGGER_PINO,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Logger => createAppLogger(config),
    },
    {
      provide: AppLogger,
      inject: [APP_LOGGER_PINO],
      useFactory: (logger: Logger): AppLogger => new AppLogger(logger),
    },
  ],
  exports: [AppLogger, APP_LOGGER_PINO],
})
export class LoggerModule {}
