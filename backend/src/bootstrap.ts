import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { APP_CONFIG, type AppConfig } from './config/configuration.js';
import { ApiError } from './common/errors/api-error.js';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { flattenValidationErrors } from './common/errors/validation-errors.js';
import { AppLogger } from './common/logging/app-logger.service.js';
import { requestIdMiddleware } from './common/http/request-id.middleware.js';
import type { RequestWithContext } from './common/http/request-context.js';
import { setupSwagger } from './swagger.js';

/**
 * Applies global HTTP middleware, pipes, filters, CORS, security headers and Swagger.
 * Shared by main.ts and the end-to-end tests.
 */
export function configureApp(app: INestApplication, logger: Logger): void {
  const config = app.get<AppConfig>(APP_CONFIG);

  app.setGlobalPrefix('api/v1');

  app.use(
    helmet({
      // Swagger UI uses inline scripts. Disable CSP only while Swagger is enabled.
      contentSecurityPolicy: config.swaggerEnabled ? false : undefined,
    }),
  );
  app.use(cookieParser());

  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'Idempotency-Key',
      'X-Request-Id',
      'X-Management-Token',
    ],
    exposedHeaders: ['X-Request-Id', 'Idempotency-Replayed'],
    maxAge: 600,
  });

  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger,
      genReqId: (request) => (request as RequestWithContext).requestId,
      customAttributeKeys: { reqId: 'requestId' },
      autoLogging: {
        ignore: (request) => {
          const url = request.url ?? '';
          return url.startsWith('/api/v1/health') || url.startsWith('/api/docs');
        },
      },
    }),
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', flattenValidationErrors(errors)),
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter(app.get(AppLogger)));
  app.enableShutdownHooks();

  if (config.swaggerEnabled) {
    setupSwagger(app, config);
  }
}
