import request from 'supertest';
import { server, createUserSession, type LoggedInSession } from './http.js';
import type { TestApp } from './test-app.js';

export function apiFor(context: TestApp, accessToken: string) {
  const withAuth = (req: request.Test): request.Test =>
    req.set('Authorization', `Bearer ${accessToken}`);
  return {
    get: (path: string) => withAuth(request(server(context)).get(path)),
    post: (path: string) => withAuth(request(server(context)).post(path)),
    patch: (path: string) => withAuth(request(server(context)).patch(path)),
    put: (path: string) => withAuth(request(server(context)).put(path)),
    delete: (path: string) => withAuth(request(server(context)).delete(path)),
  };
}

export interface TenantBusiness {
  id: string;
  name: string;
  timezone: string;
  slotStepMinutes: number;
  isPublished: boolean;
  publishedAt: string | null;
}

export interface Tenant {
  session: LoggedInSession;
  business: TenantBusiness;
}

export async function createTenant(
  context: TestApp,
  email: string,
  businessBody: Record<string, unknown> = {},
): Promise<Tenant> {
  const session = await createUserSession(context, email);
  const response = await apiFor(context, session.accessToken)
    .post('/api/v1/businesses')
    .send({ name: 'Test Business', ...businessBody });
  if (response.status !== 201) {
    throw new Error(`Business creation failed for ${email}: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { session, business: response.body.business as TenantBusiness };
}

export function expectStatus(
  response: request.Response,
  status: number,
  label = 'request',
): request.Response {
  if (response.status !== status) {
    throw new Error(`${label} expected ${status} but got ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return response;
}
