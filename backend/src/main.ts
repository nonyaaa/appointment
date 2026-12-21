import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { Logger } from 'pino';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { APP_CONFIG, type AppConfig } from './config/configuration.js';
import { AppLogger } from './common/logging/app-logger.service.js';
import { APP_LOGGER_PINO } from './common/logging/logger.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get<AppConfig>(APP_CONFIG);
  const logger = app.get<Logger>(APP_LOGGER_PINO);
  app.useLogger(app.get(AppLogger));
  configureApp(app, logger);
  await app.listen(config.port);
  logger.info(`Slotwise API is listening on http://127.0.0.1:${config.port}`);
}

bootstrap().catch((error: unknown) => {
  // Startup failed before the structured logger was available.
  console.error('Failed to start the Slotwise API:', error instanceof Error ? error.message : error);
  process.exit(1);
});
