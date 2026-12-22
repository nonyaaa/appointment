import request from 'supertest';
import type { TestApp } from './test-app.js';

export const TEST_ORIGIN = 'http://localhost:4200';
export const TEST_PASSWORD = 'test-password-12345';
export const REFRESH_COOKIE = 'slotwise_refresh';

export function server(context: TestApp) {
  return context.app.getHttpServer();
}

export function extractRefreshCookie(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  for (const cookie of cookies) {
    const firstPair = cookie.split(';')[0];
    if (firstPair?.startsWith(`${REFRESH_COOKIE}=`)) {
      return decodeURIComponent(firstPair.slice(REFRESH_COOKIE.length + 1));
    }
  }
  throw new Error('Refresh cookie was not set on the response.');
}

export function hasRefreshCookie(response: request.Response): boolean {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  return cookies.some((cookie) => cookie.startsWith(`${REFRESH_COOKIE}=`));
}

export function tokenFromEmail(text: string): string {
  const match = /[?&]token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) {
    throw new Error('No token found in the captured email.');
  }
  return decodeURIComponent(match[1]);
}

export const TEST_PHONE = '+1 555 000 0000';

export async function registerUser(
  context: TestApp,
  email: string,
  password: string = TEST_PASSWORD,
  name?: string,
  phone: string = TEST_PHONE,
): Promise<request.Response> {
  const payload: Record<string, string> = { email, password, phone };
  if (name) {
    payload.name = name;
  }
  return request(server(context)).post('/api/v1/auth/register').send(payload);
}

export interface LoggedInSession {
  accessToken: string;
  csrfToken: string;
  refreshCookie: string;
  userId: string;
}

export async function loginUser(
  context: TestApp,
  email: string,
  password: string = TEST_PASSWORD,
): Promise<LoggedInSession> {
  const response = await request(server(context))
    .post('/api/v1/auth/login')
    .set('Origin', TEST_ORIGIN)
    .send({ email, password });
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return {
    accessToken: response.body.accessToken as string,
    csrfToken: response.body.csrfToken as string,
    refreshCookie: extractRefreshCookie(response),
    userId: response.body.user.id as string,
  };
}

/** Registers a user and returns a logged-in session. Login is allowed before email verification. */
export async function createUserSession(
  context: TestApp,
  email: string,
  password: string = TEST_PASSWORD,
  name?: string,
): Promise<LoggedInSession> {
  const registered = await registerUser(context, email, password, name);
  if (registered.status !== 201) {
    throw new Error(`Registration failed for ${email}: ${registered.status} ${JSON.stringify(registered.body)}`);
  }
  return loginUser(context, email, password);
}

export async function verifyEmailFor(context: TestApp, email: string): Promise<void> {
  const message = context.emails.find((item) => item.to === email.toLowerCase() && item.subject.includes('Verify'));
  if (!message) {
    throw new Error(`No verification email found for ${email}.`);
  }
  const token = tokenFromEmail(message.text);
  const response = await request(server(context)).post('/api/v1/auth/email/verify').send({ token });
  if (response.status !== 200) {
    throw new Error(`Verification failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
}
