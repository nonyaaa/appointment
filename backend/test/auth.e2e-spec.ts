import request from 'supertest';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import {
  createUserSession,
  extractRefreshCookie,
  hasRefreshCookie,
  loginUser,
  registerUser,
  server,
  TEST_ORIGIN,
  TEST_PASSWORD,
  tokenFromEmail,
  verifyEmailFor,
} from './helpers/http.js';

function refreshRequest(context: TestApp, cookie: string, csrfToken?: string) {
  const req = request(server(context))
    .post('/api/v1/auth/refresh')
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', `slotwise_refresh=${cookie}`);
  if (csrfToken !== undefined) {
    req.set('X-CSRF-Token', csrfToken);
  }
  return req.send({});
}

describe('Authentication (e2e)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    ctx.emails.length = 0;
  });

  it('registers a user with an Argon2id password hash and verifies email once', async () => {
    const response = await request(server(ctx))
      .post('/api/v1/auth/register')
      .send({ email: ' Alice@Example.com ', password: TEST_PASSWORD, name: ' Alice ', phone: ' +1 555 010 0001 ' });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ message: expect.any(String) });

    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } });
    expect(user.name).toBe('Alice');
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.emailVerifiedAt).toBeNull();

    expect(ctx.emails).toHaveLength(1);
    expect(ctx.emails[0]?.to).toBe('alice@example.com');
    expect(ctx.emails[0]?.subject).toContain('Verify');

    const token = tokenFromEmail(ctx.emails[0]!.text);
    const verify = await request(server(ctx)).post('/api/v1/auth/email/verify').send({ token });
    expect(verify.status).toBe(200);
    expect(verify.body.message).toContain('verified');

    const verified = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(verified.emailVerifiedAt).toBeInstanceOf(Date);

    const reuse = await request(server(ctx)).post('/api/v1/auth/email/verify').send({ token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('INVALID_TOKEN');
  });

  it('returns the same generic response for a duplicate registration and creates no second user', async () => {
    const first = await registerUser(ctx, 'dupe@example.com');
    const second = await registerUser(ctx, 'dupe@example.com');

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await ctx.prisma.user.count({ where: { email: 'dupe@example.com' } })).toBe(1);
    expect(ctx.emails.filter((email) => email.to === 'dupe@example.com')).toHaveLength(1);
  });

  it('logs in, sets a hardened refresh cookie, and returns the current user from GET /me', async () => {
    await registerUser(ctx, 'alice@example.com', TEST_PASSWORD, 'Alice');

    const login = await request(server(ctx))
      .post('/api/v1/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'ALICE@EXAMPLE.COM', password: TEST_PASSWORD });

    expect(login.status).toBe(200);
    expect(login.body.accessToken).toEqual(expect.any(String));
    expect(login.body.csrfToken).toEqual(expect.any(String));
    expect(login.body.user).toMatchObject({
      email: 'alice@example.com',
      name: 'Alice',
      emailVerifiedAt: null,
    });
    expect(login.body.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(login.body)).not.toContain('$argon2id$');

    const setCookie = login.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie);
    expect(cookieHeader).toContain('slotwise_refresh=');
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Strict');
    expect(cookieHeader).toContain('Path=/api/v1/auth');

    const me = await request(server(ctx))
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: 'alice@example.com', name: 'Alice' });
    expect(me.body).not.toHaveProperty('passwordHash');

    const unauthenticated = await request(server(ctx)).get('/api/v1/me');
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHENTICATED');

    const malformed = await request(server(ctx))
      .get('/api/v1/me')
      .set('Authorization', 'Bearer not-a-real-token');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('returns the same generic error for a wrong password and an unknown account', async () => {
    await registerUser(ctx, 'bob@example.com');

    const wrongPassword = await request(server(ctx))
      .post('/api/v1/auth/login')
      .send({ email: 'bob@example.com', password: 'definitely-wrong-password' });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPassword.body.error.message).toBe('Invalid email or password.');
    expect(hasRefreshCookie(wrongPassword)).toBe(false);

    const unknownAccount = await request(server(ctx))
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: TEST_PASSWORD });
    expect(unknownAccount.status).toBe(401);
    expect(unknownAccount.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownAccount.body.error.message).toBe('Invalid email or password.');
    expect(hasRefreshCookie(unknownAccount)).toBe(false);
  });

  it('rotates refresh tokens and enforces CSRF and origin checks', async () => {
    await registerUser(ctx, 'carol@example.com');
    const login = await request(server(ctx))
      .post('/api/v1/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'carol@example.com', password: TEST_PASSWORD });

    const cookie1 = extractRefreshCookie(login);
    const csrf1 = login.body.csrfToken as string;
    const access1 = login.body.accessToken as string;

    const noCsrf = await refreshRequest(ctx, cookie1);
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const badOrigin = await request(server(ctx))
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', `slotwise_refresh=${cookie1}`)
      .set('X-CSRF-Token', csrf1)
      .send({});
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('ORIGIN_NOT_ALLOWED');

    // Failed CSRF/origin attempts must not consume the valid token.
    const rotated = await refreshRequest(ctx, cookie1, csrf1);
    expect(rotated.status).toBe(200);
    expect(rotated.body.accessToken).not.toBe(access1);
    expect(rotated.body.csrfToken).not.toBe(csrf1);

    const cookie2 = extractRefreshCookie(rotated);
    expect(cookie2).not.toBe(cookie1);

    const me = await request(server(ctx))
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${rotated.body.accessToken}`);
    expect(me.status).toBe(200);

    const rotatedAgain = await refreshRequest(ctx, cookie2, rotated.body.csrfToken as string);
    expect(rotatedAgain.status).toBe(200);
    expect(extractRefreshCookie(rotatedAgain)).not.toBe(cookie2);
  });

  it('detects refresh token reuse and revokes the whole token family', async () => {
    await registerUser(ctx, 'reuse@example.com');
    const session = await loginUser(ctx, 'reuse@example.com');

    const firstRotation = await refreshRequest(ctx, session.refreshCookie, session.csrfToken);
    expect(firstRotation.status).toBe(200);
    const rotatedCookie = extractRefreshCookie(firstRotation);
    const rotatedCsrf = firstRotation.body.csrfToken as string;

    // Replaying the already-rotated token is reuse.
    const replay = await refreshRequest(ctx, session.refreshCookie, session.csrfToken);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('SESSION_INVALID');

    // The family is now revoked, so even the newest token stops working.
    const afterReuse = await refreshRequest(ctx, rotatedCookie, rotatedCsrf);
    expect(afterReuse.status).toBe(401);
    expect(afterReuse.body.error.code).toBe('SESSION_INVALID');

    const tokens = await ctx.prisma.refreshToken.findMany({ where: { userId: session.userId } });
    expect(tokens.length).toBeGreaterThanOrEqual(2);
    expect(tokens.every((token) => token.revokedAt !== null)).toBe(true);
  });

  it('logs out one session and logs out all sessions', async () => {
    await registerUser(ctx, 'dana@example.com', TEST_PASSWORD);
    await verifyEmailFor(ctx, 'dana@example.com');
    const session = await loginUser(ctx, 'dana@example.com');

    const wrongCsrf = await request(server(ctx))
      .post('/api/v1/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `slotwise_refresh=${session.refreshCookie}`)
      .set('X-CSRF-Token', 'wrong-csrf-token')
      .send({});
    expect(wrongCsrf.status).toBe(403);
    expect(wrongCsrf.body.error.code).toBe('CSRF_INVALID');

    const logout = await request(server(ctx))
      .post('/api/v1/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `slotwise_refresh=${session.refreshCookie}`)
      .set('X-CSRF-Token', session.csrfToken)
      .send({});
    expect(logout.status).toBe(204);

    const afterLogout = await refreshRequest(ctx, session.refreshCookie, session.csrfToken);
    expect(afterLogout.status).toBe(401);

    const sessionA = await loginUser(ctx, 'dana@example.com');
    const sessionB = await loginUser(ctx, 'dana@example.com');

    const logoutAll = await request(server(ctx))
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${sessionA.accessToken}`)
      .send({});
    expect(logoutAll.status).toBe(204);

    expect((await refreshRequest(ctx, sessionA.refreshCookie, sessionA.csrfToken)).status).toBe(401);
    expect((await refreshRequest(ctx, sessionB.refreshCookie, sessionB.csrfToken)).status).toBe(401);
  });

  it('supports forgot/reset password without account enumeration and revokes existing sessions', async () => {
    await registerUser(ctx, 'dora@example.com');
    const priorSession = await loginUser(ctx, 'dora@example.com');
    ctx.emails.length = 0;

    const unknown = await request(server(ctx))
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(202);
    expect(ctx.emails).toHaveLength(0);

    const known = await request(server(ctx))
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'DORA@example.com' });
    expect(known.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    expect(ctx.emails).toHaveLength(1);
    expect(ctx.emails[0]?.subject).toContain('Reset');

    const resetToken = tokenFromEmail(ctx.emails[0]!.text);

    const invalid = await request(server(ctx))
      .post('/api/v1/auth/password/reset')
      .send({ token: 'a'.repeat(43), newPassword: 'new-password-67890' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_TOKEN');

    const newPassword = 'new-password-67890';
    const reset = await request(server(ctx))
      .post('/api/v1/auth/password/reset')
      .send({ token: resetToken, newPassword });
    expect(reset.status).toBe(200);

    const oldLogin = await request(server(ctx))
      .post('/api/v1/auth/login')
      .send({ email: 'dora@example.com', password: TEST_PASSWORD });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(server(ctx))
      .post('/api/v1/auth/login')
      .send({ email: 'dora@example.com', password: newPassword });
    expect(newLogin.status).toBe(200);

    const priorSessionAfterReset = await refreshRequest(ctx, priorSession.refreshCookie, priorSession.csrfToken);
    expect(priorSessionAfterReset.status).toBe(401);

    const resetTokenReuse = await request(server(ctx))
      .post('/api/v1/auth/password/reset')
      .send({ token: resetToken, newPassword: 'another-password-24680' });
    expect(resetTokenReuse.status).toBe(400);
    expect(resetTokenReuse.body.error.code).toBe('INVALID_TOKEN');
  });

  it('resends verification email and invalidates the previous token', async () => {
    await registerUser(ctx, 'erin@example.com');
    expect(ctx.emails).toHaveLength(1);
    const firstToken = tokenFromEmail(ctx.emails[0]!.text);
    const session = await loginUser(ctx, 'erin@example.com');

    const unauthenticated = await request(server(ctx)).post('/api/v1/auth/email/resend').send({});
    expect(unauthenticated.status).toBe(401);

    const resend = await request(server(ctx))
      .post('/api/v1/auth/email/resend')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({});
    expect(resend.status).toBe(202);
    expect(ctx.emails).toHaveLength(2);
    const secondToken = tokenFromEmail(ctx.emails[1]!.text);
    expect(secondToken).not.toBe(firstToken);

    const oldToken = await request(server(ctx)).post('/api/v1/auth/email/verify').send({ token: firstToken });
    expect(oldToken.status).toBe(400);

    const newToken = await request(server(ctx)).post('/api/v1/auth/email/verify').send({ token: secondToken });
    expect(newToken.status).toBe(200);

    const afterVerified = await request(server(ctx))
      .post('/api/v1/auth/email/resend')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({});
    expect(afterVerified.status).toBe(202);
    expect(ctx.emails).toHaveLength(2);
  });

  it('rejects invalid input and unknown fields with the standard error envelope', async () => {
    const response = await request(server(ctx))
      .post('/api/v1/auth/register')
      .set('X-Request-Id', 'validation-test-0001')
      .send({ email: 'not-an-email', password: 'short', unexpectedField: true });

    expect(response.status).toBe(400);
    expect(response.headers['x-request-id']).toBe('validation-test-0001');
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      requestId: 'validation-test-0001',
    });
    expect(Array.isArray(response.body.error.details)).toBe(true);
    const fields = (response.body.error.details as Array<{ field: string }>).map((issue) => issue.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'unexpectedField']));

    const shortReset = await request(server(ctx))
      .post('/api/v1/auth/password/reset')
      .send({ token: 'b'.repeat(43), newPassword: 'short' });
    expect(shortReset.status).toBe(400);
    const resetFields = (shortReset.body.error.details as Array<{ field: string }>).map((issue) => issue.field);
    expect(resetFields).toContain('newPassword');

    const loginWithExtra = await request(server(ctx))
      .post('/api/v1/auth/login')
      .send({ email: 'bob@example.com', password: TEST_PASSWORD, admin: true });
    expect(loginWithExtra.status).toBe(400);
    expect(loginWithExtra.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('updates the display name with PATCH /me and requires authentication', async () => {
    const session = await createUserSession(ctx, 'profile@example.com', TEST_PASSWORD, 'Old Name');

    const updated = await request(server(ctx))
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: '  New Name  ' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ email: 'profile@example.com', name: 'New Name' });
    expect(updated.body).not.toHaveProperty('passwordHash');

    const cleared = await request(server(ctx))
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.name).toBeNull();

    const tooLong = await request(server(ctx))
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: 'x'.repeat(121) });
    expect(tooLong.status).toBe(400);

    const anonymous = await request(server(ctx)).patch('/api/v1/me').send({ name: 'Nobody' });
    expect(anonymous.status).toBe(401);
  });
});
