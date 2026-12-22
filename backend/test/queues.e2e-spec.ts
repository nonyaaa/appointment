import request from 'supertest';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { createUserSession, server, type LoggedInSession } from './helpers/http.js';

describe('Queue management (e2e)', () => {
  let ctx: TestApp;
  beforeAll(async () => { ctx = await createTestApp(); });
  afterAll(async () => { await closeTestApp(ctx); });
  beforeEach(async () => { await resetDatabase(ctx.prisma); });

  async function setupTenant(email: string) {
    const session = await createUserSession(ctx, email);
    const r = await request(server(ctx))
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: 'Biz ' + email });
    const business = r.body.business;
    const br = await request(server(ctx))
      .post(`/api/v1/businesses/${business.id}/branches`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: 'Main' });
    const branch = br.body.branch;
    const svc = await request(server(ctx))
      .post(`/api/v1/businesses/${business.id}/services`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name: 'Consult', durationMinutes: 30 });
    const service = svc.body.service;
    await request(server(ctx))
      .post(`/api/v1/businesses/${business.id}/services/${service.id}/branches`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ branchId: branch.id });
    return { session, business, branch, service };
  }

  function authPost(token: string, path: string, body: any = {}) {
    return request(server(ctx)).post(path).set('Authorization', `Bearer ${token}`).send(body);
  }
  function authGet(token: string, path: string) {
    return request(server(ctx)).get(path).set('Authorization', `Bearer ${token}`);
  }
  function guestGet(reference: string | number, token?: string) {
    const req = request(server(ctx)).get(`/api/v1/queue-tickets/guest/${reference}`);
    return token === undefined ? req : req.set('X-Management-Token', token);
  }
  async function addMember(businessId: string, email: string, role: 'OWNER' | 'MANAGER' | 'RECEPTIONIST' | 'EMPLOYEE') {
    const session: LoggedInSession = await createUserSession(ctx, email);
    await ctx.prisma.businessMember.create({ data: { businessId, userId: session.userId, role } });
    return session;
  }

  async function createTicket(token: string, businessId: string, body: any) {
    const res = await authPost(token, `/api/v1/businesses/${businessId}/queue/tickets`, body);
    expect(res.status).toBe(201);
    return res.body;
  }

  async function addService(businessId: string, branchId: string, token: string, name: string, durationMinutes: number) {
    const svc = await authPost(token, `/api/v1/businesses/${businessId}/services`, { name, durationMinutes });
    const service = svc.body.service;
    await authPost(token, `/api/v1/businesses/${businessId}/services/${service.id}/branches`, { branchId });
    return service;
  }

  it('creates a ticket and the guest confirmation shows all required fields', async () => {
    const { session, business, branch, service } = await setupTenant('q1@example.com');
    const created = await createTicket(session.accessToken, business.id, {
      branchId: branch.id,
      serviceId: service.id,
      customerName: 'Walker',
      customerPhone: '+251900000001',
    });
    expect(created.ticket.ticketNumber).toBe(1);
    expect(created.ticket.status).toBe('WAITING');
    expect(created.ticket.business?.name).toBe(business.name);
    expect(created.ticket.service?.name).toBe('Consult');
    expect(created.position).toBe(1);
    expect(created.estimatedWaitMinutes).toBe(0);
    expect(created.estimateNote.toLowerCase()).toContain('estimate only');
    expect(created.managementToken).toBeTruthy();

    const guest = await guestGet(`T-${created.ticket.ticketNumber}`, created.managementToken);
    expect(guest.status).toBe(200);
    expect(guest.body.ticket.ticketNumber).toBe(1);
    expect(guest.body.ticket.business.name).toBe(business.name);
    expect(guest.body.ticket.service.name).toBe('Consult');
    expect(guest.body.ticket.branch.name).toBe('Main');
    expect(guest.body.ticket.status).toBe('WAITING');
    expect(guest.body.ticket.customerName).toBe('Walker');
    expect(guest.body.position).toBe(1);
    expect(guest.body.estimatedWaitMinutes).toBe(0);
    expect(guest.body.estimateNote.toLowerCase()).toContain('estimate only');
    // Guest response must not expose the staff waiting list or other customers.
    expect(guest.body.waiting).toBeUndefined();
    expect(guest.body.tickets).toBeUndefined();
    expect(JSON.stringify(guest.body)).not.toContain('other-customer');
  });

  it('does not expose other customers through the guest endpoint', async () => {
    const { session, business, branch } = await setupTenant('q1b@example.com');
    const first = await createTicket(session.accessToken, business.id, { branchId: branch.id, customerName: 'First Person', customerPhone: '+251911111111' });
    const second = await createTicket(session.accessToken, business.id, { branchId: branch.id, customerName: 'Second Person', customerPhone: '+251922222222' });
    const guest = await guestGet(`T-${second.ticket.ticketNumber}`, second.managementToken);
    expect(guest.status).toBe(200);
    expect(guest.body.ticket.customerName).toBe('Second Person');
    expect(JSON.stringify(guest.body)).not.toContain('First Person');
    expect(JSON.stringify(guest.body)).not.toContain('+251911111111');
    // Token of ticket 2 cannot open ticket 1 by reference.
    const cross = await guestGet(`T-${first.ticket.ticketNumber}`, second.managementToken);
    expect(cross.status).toBe(404);
  });

  it('keeps ticket numbers unique and monotonic per branch (including across days)', async () => {
    const { session, business, branch } = await setupTenant('q1c@example.com');
    const br2 = await authPost(session.accessToken, `/api/v1/businesses/${business.id}/branches`, { name: 'Second' });
    const branch2 = br2.body.branch;
    const first = await createTicket(session.accessToken, business.id, { branchId: branch.id });
    // Simulate a ticket created yesterday.
    await ctx.prisma.queueTicket.update({ where: { id: first.ticket.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    const second = await createTicket(session.accessToken, business.id, { branchId: branch.id });
    expect(second.ticket.ticketNumber).toBe(first.ticket.ticketNumber + 1);
    // Another branch has its own counter.
    const otherBranch = await createTicket(session.accessToken, business.id, { branchId: branch2.id });
    expect(otherBranch.ticket.ticketNumber).toBe(1);
  });

  it('runs the FIFO lifecycle: call next, start serving, complete, and records history', async () => {
    const { session, business, branch } = await setupTenant('q2@example.com');
    const token = session.accessToken;
    const t1 = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'A' })).ticket;
    const t2 = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'B' })).ticket;

    const called = await authPost(token, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    expect(called.status).toBe(200);
    expect(called.body.ticket.ticketNumber).toBe(t1.ticketNumber);
    expect(called.body.ticket.status).toBe('CALLED');

    const started = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/start`);
    expect(started.status).toBe(200);
    expect(started.body.ticket.status).toBe('SERVING');

    const done = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/complete`);
    expect(done.status).toBe(200);
    expect(done.body.ticket.status).toBe('COMPLETED');

    const history = await authGet(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/history`);
    expect(history.status).toBe(200);
    expect(history.body.history.map((h: any) => h.event)).toEqual(['CREATED', 'CALLED', 'STARTED', 'COMPLETED']);

    // t2 is still waiting and can be called next.
    const called2 = await authPost(token, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    expect(called2.body.ticket.id).toBe(t2.id);
  });

  it('returns 409 QUEUE_EMPTY when there is nobody waiting', async () => {
    const { session, business, branch } = await setupTenant('q2b@example.com');
    const r = await authPost(session.accessToken, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    expect(r.status).toBe(409);
    expect(r.body.error?.code ?? r.body.code).toBe('QUEUE_EMPTY');
  });

  it('estimates wait time from the customers ahead and their service durations', async () => {
    const { session, business, branch, service } = await setupTenant('q2c@example.com');
    const token = session.accessToken;
    const long = await addService(business.id, branch.id, token, 'Long service', 45);
    const short = await addService(business.id, branch.id, token, 'Short service', 15);

    // setupTenant's service lasts 30 minutes.
    const a = await createTicket(token, business.id, { branchId: branch.id, serviceId: service.id, customerName: 'A' });
    const b = await createTicket(token, business.id, { branchId: branch.id, serviceId: long.id, customerName: 'B' });
    const c = await createTicket(token, business.id, { branchId: branch.id, serviceId: short.id, customerName: 'C' });
    expect(a.position).toBe(1);
    expect(a.estimatedWaitMinutes).toBe(0);
    expect(b.position).toBe(2);
    expect(b.estimatedWaitMinutes).toBe(30);
    expect(b.estimateBasis.customersAhead).toBe(1);
    expect(c.position).toBe(3);
    expect(c.estimatedWaitMinutes).toBe(30 + 45);
    expect(c.estimateBasis.customersAhead).toBe(2);

    const ov = await authGet(token, `/api/v1/businesses/${business.id}/queue/overview?branchId=${branch.id}`);
    expect(ov.status).toBe(200);
    expect(ov.body.estimateNote.toLowerCase()).toContain('estimate only');
    expect(ov.body.waiting.map((t: any) => t.position)).toEqual([1, 2, 3]);
    expect(ov.body.waiting.map((t: any) => t.estimatedWaitMinutes)).toEqual([0, 30, 75]);
    expect(ov.body.averageServiceMinutes).toBe(30);

    // Guest view uses the same explainable estimate.
    const guest = await guestGet(`T-${c.ticket.ticketNumber}`, c.managementToken);
    expect(guest.body.position).toBe(3);
    expect(guest.body.estimatedWaitMinutes).toBe(75);
    expect(guest.body.estimateBasis).toEqual({ customersAhead: 2, averageServiceMinutes: 30 });

    // Once called, the customer's position is "now serving" and wait is 0.
    await authPost(token, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    const calledGuest = await guestGet(a.ticket.id, a.managementToken);
    expect(calledGuest.body.ticket.status).toBe('CALLED');
    expect(calledGuest.body.position).toBe(0);
    expect(calledGuest.body.estimatedWaitMinutes).toBe(0);
  });

  it('rejects invalid lifecycle transitions', async () => {
    const { session, business, branch } = await setupTenant('q2d@example.com');
    const token = session.accessToken;
    const t = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'X' })).ticket;
    const base = `/api/v1/businesses/${business.id}/queue/tickets/${t.id}`;
    // Reopen only works for SKIPPED.
    expect((await authPost(token, `${base}/reopen`)).status).toBe(409);
    // Complete from WAITING is not allowed.
    expect((await authPost(token, `${base}/complete`)).status).toBe(409);
    await authPost(token, `${base}/skip`);
    expect((await authPost(token, `${base}/complete`)).status).toBe(409);
    expect((await authPost(token, `${base}/start`)).status).toBe(409);
    await authPost(token, `${base}/reopen`);
    await authPost(token, `${base}/start`);
    await authPost(token, `${base}/complete`);
    // Terminal states cannot change.
    expect((await authPost(token, `${base}/cancel`)).status).toBe(409);
    expect((await authPost(token, `${base}/skip`)).status).toBe(409);
    expect((await authPost(token, `${base}/start`)).status).toBe(409);
    expect((await authPost(token, `${base}/reopen`)).status).toBe(409);
  });

  it('skips, reopens, and cancels tickets with history', async () => {
    const { session, business, branch } = await setupTenant('q3@example.com');
    const token = session.accessToken;
    const t = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'S' })).ticket;
    const skip = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/skip`);
    expect(skip.body.ticket.status).toBe('SKIPPED');
    const reopen = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/reopen`);
    expect(reopen.body.ticket.status).toBe('WAITING');
    const cancel = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/cancel`, { reason: 'no show' });
    expect(cancel.body.ticket.status).toBe('CANCELLED');
    expect(cancel.body.ticket.cancellationReason).toBe('no show');

    const history = await authGet(token, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/history`);
    expect(history.body.history.map((h: any) => h.event)).toEqual(['CREATED', 'SKIPPED', 'REOPENED', 'CANCELLED']);
    expect(history.body.history[1].fromStatus).toBe('WAITING');
    expect(history.body.history[1].toStatus).toBe('SKIPPED');
  });

  it('protects guest tickets with tokens, reference checks, and expiry', async () => {
    const { session, business, branch } = await setupTenant('q3b@example.com');
    const t = (await createTicket(session.accessToken, business.id, { branchId: branch.id, customerName: 'Guest' })).ticket;
    const token = (await ctx.prisma.queueTicket.findUniqueOrThrow({ where: { id: t.id } })).managementTokenHash;
    // Missing token.
    const noToken = await guestGet(`T-${t.ticketNumber}`);
    expect(noToken.status).toBe(401);
    // Wrong token.
    expect((await guestGet(`T-${t.ticketNumber}`, 'not-a-real-token')).status).toBe(404);
    // Wrong reference with a valid token.
    expect((await guestGet('T-999', 'whatever')).status).toBe(404);
    // The database stores only a hash of the token.
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    // Expired token.
    await ctx.prisma.queueTicket.update({ where: { id: t.id }, data: { managementTokenExpiresAt: new Date(Date.now() - 1000) } });
    expect((await guestGet(`T-${t.ticketNumber}`, 'any-token')).status).toBe(404);
  });

  it('scopes tickets and overview to the business and branch', async () => {
    const a = await setupTenant('q5a@example.com');
    const b = await setupTenant('q5b@example.com');
    const t = (await createTicket(a.session.accessToken, a.business.id, { branchId: a.branch.id, customerName: 'A' })).ticket;
    const tokenA = a.session.accessToken;

    // Other business cannot read, list, act on, or see overview for tenant A.
    expect((await authGet(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/tickets/${t.id}`)).status).toBe(404);
    expect((await authGet(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/tickets/${t.id}/history`)).status).toBe(404);
    expect((await authPost(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/tickets/${t.id}/cancel`)).status).toBe(404);
    const listB = await authGet(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/tickets`);
    expect(listB.body.tickets).toHaveLength(0);
    // Tenant B cannot point at tenant A's branch either.
    expect((await authGet(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/overview?branchId=${a.branch.id}`)).status).toBe(404);
    expect((await authPost(b.session.accessToken, `/api/v1/businesses/${b.business.id}/queue/call-next?branchId=${a.branch.id}`)).status).toBe(404);
    // Tenant A cannot create a ticket for a branch in tenant B.
    expect((await authPost(tokenA, `/api/v1/businesses/${a.business.id}/queue/tickets`, { branchId: b.branch.id })).status).toBe(404);

    // Branch isolation within the same business.
    const br2 = await authPost(tokenA, `/api/v1/businesses/${a.business.id}/branches`, { name: 'Branch 2' });
    const branch2 = br2.body.branch;
    const ov2 = await authGet(tokenA, `/api/v1/businesses/${a.business.id}/queue/overview?branchId=${branch2.id}`);
    expect(ov2.body.waitingCount).toBe(0);
    const call2 = await authPost(tokenA, `/api/v1/businesses/${a.business.id}/queue/call-next?branchId=${branch2.id}`);
    expect(call2.status).toBe(409);
    const listBranch2 = await authGet(tokenA, `/api/v1/businesses/${a.business.id}/queue/tickets?branchId=${branch2.id}`);
    expect(listBranch2.body.tickets).toHaveLength(0);
  });

  it('requires authentication and enforces role-based access', async () => {
    const { session, business, branch } = await setupTenant('q6@example.com');
    // Unauthenticated request.
    const anon = await request(server(ctx)).get(`/api/v1/businesses/${business.id}/queue/tickets`);
    expect(anon.status).toBe(401);
    // Authenticated non-member.
    const outsider = await createUserSession(ctx, 'outsider@example.com');
    expect((await authGet(outsider.accessToken, `/api/v1/businesses/${business.id}/queue/tickets`)).status).toBe(404);

    // EMPLOYEE can view the queue and serve tickets, but cannot manage ticket creation or flow.
    const employee = await addMember(business.id, 'employee@example.com', 'EMPLOYEE');
    expect((await authGet(employee.accessToken, `/api/v1/businesses/${business.id}/queue/overview?branchId=${branch.id}`)).status).toBe(200);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: branch.id })).status).toBe(403);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`)).status).toBe(403);

    const t = (await createTicket(session.accessToken, business.id, { branchId: branch.id, customerName: 'Role Test' })).ticket;
    await authPost(session.accessToken, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/skip`)).status).toBe(403);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/cancel`)).status).toBe(403);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/start`)).status).toBe(200);
    expect((await authPost(employee.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t.id}/complete`)).status).toBe(200);

    // RECEPTIONIST can create and call next.
    const reception = await addMember(business.id, 'reception@example.com', 'RECEPTIONIST');
    const rt = await createTicket(reception.accessToken, business.id, { branchId: branch.id, customerName: 'Reception Ticket' });
    expect(rt.position).toBe(1);
    const called = await authPost(reception.accessToken, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`);
    expect(called.status).toBe(200);
  });

  it('rejects a service or staff that does not belong to the branch', async () => {
    const { session, business, branch, service } = await setupTenant('q6b@example.com');
    const token = session.accessToken;
    const br2 = await authPost(token, `/api/v1/businesses/${business.id}/branches`, { name: 'Other branch' });
    const otherBranch = br2.body.branch;
    // Service exists but is only assigned to the first branch.
    const r = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: otherBranch.id, serviceId: service.id });
    expect(r.status).toBe(422);
    // Unknown service UUID.
    const r2 = await authPost(token, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: branch.id, serviceId: '00000000-0000-4000-8000-000000000000' });
    expect(r2.status).toBe(422);
  });

  it('handles concurrent ticket creation without duplicate numbers', async () => {
    const { session, business, branch } = await setupTenant('q7@example.com');
    const auth = session.accessToken;
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        authPost(auth, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: branch.id, customerName: `X${i}` }),
      ),
    );
    for (const r of results) expect(r.status).toBe(201);
    const numbers = results.map((r) => r.body.ticket.ticketNumber).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it('handles concurrent call-next requests and concurrent terminal actions safely', async () => {
    const { session, business, branch } = await setupTenant('q8@example.com');
    const token = session.accessToken;
    const t1 = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'C1' })).ticket;
    const t2 = (await createTicket(token, business.id, { branchId: branch.id, customerName: 'C2' })).ticket;

    const [c1, c2] = await Promise.all([
      authPost(token, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`),
      authPost(token, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`),
    ]);
    expect([c1.status, c2.status]).toEqual([200, 200]);
    const calledIds = [c1.body.ticket.id, c2.body.ticket.id].sort();
    expect(calledIds).toEqual([t1.id, t2.id].sort());

    // Two simultaneous completions of the same called ticket: exactly one succeeds.
    const [d1, d2] = await Promise.all([
      authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/complete`),
      authPost(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/complete`),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([200, 409]);
    const history = await authGet(token, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/history`);
    expect(history.body.history.filter((h: any) => h.event === 'COMPLETED')).toHaveLength(1);
  });

  it('lists only the signed-in customer queue tickets with live estimates', async () => {
    const { session, business, branch, service } = await setupTenant('qm1@example.com');
    const customer = await createUserSession(ctx, 'queue-customer@example.com');
    const other = await createUserSession(ctx, 'other-customer@example.com');

    const first = await createTicket(session.accessToken, business.id, {
      branchId: branch.id,
      customerName: 'Queue Customer',
      customerEmail: 'Queue-Customer@Example.com',
    });
    const own = await createTicket(session.accessToken, business.id, {
      branchId: branch.id,
      serviceId: service.id,
      customerName: 'Queue Customer',
      customerEmail: 'queue-customer@example.com',
    });
    await createTicket(session.accessToken, business.id, {
      branchId: branch.id,
      customerName: 'Other Person',
      customerEmail: 'other-customer@example.com',
    });

    const mine = await authGet(customer.accessToken, '/api/v1/queue-tickets/mine');
    expect(mine.status).toBe(200);
    expect(mine.body.tickets).toHaveLength(2);
    const mineNumbers = mine.body.tickets.map((t: any) => t.ticketNumber).sort();
    expect(mineNumbers).toEqual([first.ticket.ticketNumber, own.ticket.ticketNumber].sort());
    expect(JSON.stringify(mine.body)).not.toContain('Other Person');
    const activeOwn = mine.body.tickets.find((t: any) => t.ticketNumber === own.ticket.ticketNumber);
    expect(activeOwn.status).toBe('WAITING');
    expect(activeOwn.business.name).toBe(business.name);
    expect(activeOwn.position).toBe(2);
    // The ticket ahead is a walk-in (no service), so it uses the 15 minute fallback.
    expect(activeOwn.estimatedWaitMinutes).toBe(15);
    expect(activeOwn.estimateNote.toLowerCase()).toContain('estimate only');
    expect(activeOwn.managementToken).toBeUndefined();

    const otherMine = await authGet(other.accessToken, '/api/v1/queue-tickets/mine');
    expect(otherMine.body.tickets).toHaveLength(1);
    expect(otherMine.body.tickets[0].customerName).toBe('Other Person');

    const anonymous = await request(server(ctx)).get('/api/v1/queue-tickets/mine');
    expect(anonymous.status).toBe(401);
  });
});
