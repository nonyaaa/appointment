import request from 'supertest';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { server } from './helpers/http.js';

describe('Health endpoints and HTTP foundation (e2e)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  it('GET /api/v1/health/live returns ok without authentication', async () => {
    const response = await request(server(ctx)).get('/api/v1/health/live');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/health/ready checks the database connection', async () => {
    const response = await request(server(ctx)).get('/api/v1/health/ready');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', checks: { database: 'up' } });
  });

  it('echoes a valid X-Request-Id and generates one when missing', async () => {
    const withHeader = await request(server(ctx))
      .get('/api/v1/health/live')
      .set('X-Request-Id', 'request-id-12345');
    expect(withHeader.headers['x-request-id']).toBe('request-id-12345');

    const withoutHeader = await request(server(ctx)).get('/api/v1/health/live');
    expect(withoutHeader.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uses a consistent error envelope for unknown routes', async () => {
    const response = await request(server(ctx))
      .get('/api/v1/does-not-exist')
      .set('X-Request-Id', 'unknown-route-12345');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Resource not found.',
        requestId: 'unknown-route-12345',
      },
    });
  });

  it('serves routes under the global /api/v1 prefix only', async () => {
    const response = await request(server(ctx)).get('/health/live');
    expect(response.status).toBe(404);
  });
});
