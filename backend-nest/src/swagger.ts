import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppConfig } from './config/configuration.js';

export function setupSwagger(app: INestApplication, config: AppConfig): void {
  const builder = new DocumentBuilder()
    .setTitle('Slotwise API')
    .setDescription(
      'Multi-tenant appointment and queue platform API. All endpoints are under /api/v1. ' +
        'Errors use: { "error": { "code", "message", "details", "requestId" } }. ' +
        'Cookie-authenticated auth endpoints (refresh, logout) also require an X-CSRF-Token header.',
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
    .addCookieAuth(config.refreshToken.cookieName, { type: 'apiKey', in: 'cookie' }, 'refreshCookie')
    .addApiKey(
      { type: 'apiKey', name: 'X-Management-Token', in: 'header', description: 'Guest appointment management token from the creation response.' },
      'guest-management-token',
    )
    .addTag('Health')
    .addTag('Auth')
    .addTag('Users')
    .addTag('Categories')
    .addTag('Businesses')
    .addTag('Branches')
    .addTag('Services')
    .addTag('Staff')
    .addTag('Staff schedules')
    .addTag('Resources')
    .addTag('Availability')
    .addTag('Appointments')
    .addTag('Guest appointments')
    .build();

  const document = SwaggerModule.createDocument(app, builder);
  SwaggerModule.setup('api/docs', app, document);
}
