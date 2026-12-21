import request from 'supertest';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

describe('Queue management (e2e)', () => {
  let ctx: TestApp;
  beforeAll(async () => { ctx = await createTestApp(); });
  afterAll(async () => { await closeTestApp(ctx); });
  beforeEach(async () => { await resetDatabase(ctx.prisma); });

  async function setupTenant(email: string) {
    const { createUserSession } = await import('./helpers/http.js');
    const session = await createUserSession(ctx, email);
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const r = await api(server(ctx)).post('/api/v1/businesses').set('Authorization', `Bearer ${session.accessToken}`).send({ name: 'Biz ' + email });
    const business = r.body.business;
    // branch
    const br = await api(server(ctx)).post(`/api/v1/businesses/${business.id}/branches`).set('Authorization', `Bearer ${session.accessToken}`).send({ name: 'Main' });
    const branch = br.body.branch;
    // service
    const svc = await api(server(ctx)).post(`/api/v1/businesses/${business.id}/services`).set('Authorization', `Bearer ${session.accessToken}`).send({ name: 'Consult', durationMinutes: 30 });
    const service = svc.body.service;
    await api(server(ctx)).post(`/api/v1/businesses/${business.id}/services/${service.id}/branches`).set('Authorization', `Bearer ${session.accessToken}`).send({ branchId: branch.id });
    return { session, business, branch, service };
  }

  it('creates a ticket and retrieves via guest token', async () => {
    const { session, business, branch, service } = await setupTenant('q1@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const res = await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets`).set('Authorization', `Bearer ${session.accessToken}`).send({ branchId: branch.id, serviceId: service.id, customerName: 'Walker' });
    expect(res.status).toBe(201);
    const ticket = res.body.ticket;
    const token = res.body.managementToken;
    expect(ticket.ticketNumber).toBe(1);
    const guest = await api(server(ctx)).get(`/api/v1/queue-tickets/guest/${ticket.ticketNumber}`).set('X-Management-Token', token);
    expect(guest.status).toBe(200);
    expect(guest.body.ticket.customerName).toBe('Walker');
  });

  it('calls next, serves, completes', async () => {
    const { session, business, branch } = await setupTenant('q2@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const a = (auth: string, path: string, body?: any) => api(server(ctx)).post(path).set('Authorization', `Bearer ${auth}`).send(body || {});
    const t1 = (await a(session.accessToken, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: branch.id, customerName: 'A' })).body.ticket;
    const t2 = (await a(session.accessToken, `/api/v1/businesses/${business.id}/queue/tickets`, { branchId: branch.id, customerName: 'B' })).body.ticket;
    const called = await a(session.accessToken, `/api/v1/businesses/${business.id}/queue/call-next?branchId=${branch.id}`, {});
    expect(called.status).toBe(200);
    expect(called.body.ticket.ticketNumber).toBe(t1.ticketNumber);
    const started = await a(session.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/start`, {});
    expect(started.body.ticket.status).toBe('SERVING');
    const done = await a(session.accessToken, `/api/v1/businesses/${business.id}/queue/tickets/${t1.id}/complete`, {});
    expect(done.body.ticket.status).toBe('COMPLETED');
  });

  it('skips and reopens', async () => {
    const { session, business, branch } = await setupTenant('q3@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const auth = session.accessToken;
    const t = (await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets`).set('Authorization', `Bearer ${auth}`).send({ branchId: branch.id, customerName: 'S' })).body.ticket;
    await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets/${t.id}/skip`).set('Authorization', `Bearer ${auth}`).send({});
    const r = await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets/${t.id}/reopen`).set('Authorization', `Bearer ${auth}`).send({});
    expect(r.body.ticket.status).toBe('WAITING');
  });

  it('cancels a ticket', async () => {
    const { session, business, branch } = await setupTenant('q4@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const auth = session.accessToken;
    const t = (await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets`).set('Authorization', `Bearer ${auth}`).send({ branchId: branch.id, customerName: 'C' })).body.ticket;
    const r = await api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets/${t.id}/cancel`).set('Authorization', `Bearer ${auth}`).send({ reason: 'no show' });
    expect(r.body.ticket.status).toBe('CANCELLED');
  });

  it('enforces tenant isolation', async () => {
    const a = await setupTenant('q5a@example.com');
    const b = await setupTenant('q5b@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const t = (await api(server(ctx)).post(`/api/v1/businesses/${a.business.id}/queue/tickets`).set('Authorization', `Bearer ${a.session.accessToken}`).send({ branchId: a.branch.id, customerName: 'A' })).body.ticket;
    const r = await api(server(ctx)).get(`/api/v1/businesses/${b.business.id}/queue/tickets/${t.id}`).set('Authorization', `Bearer ${b.session.accessToken}`);
    expect(r.status).toBe(404);
  });

  it('requires authentication', async () => {
    const { business } = await setupTenant('q6@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const r = await api(server(ctx)).get(`/api/v1/businesses/${business.id}/queue/tickets`);
    expect(r.status).toBe(401);
  });

  it('handles concurrent ticket creation', async () => {
    const { session, business, branch } = await setupTenant('q7@example.com');
    const api = (await import('supertest')).default;
    const server = (await import('./helpers/http.js')).server;
    const auth = session.accessToken;
    const [r1, r2] = await Promise.all([
      api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets`).set('Authorization', `Bearer ${auth}`).send({ branchId: branch.id, customerName: 'X' }),
      api(server(ctx)).post(`/api/v1/businesses/${business.id}/queue/tickets`).set('Authorization', `Bearer ${auth}`).send({ branchId: branch.id, customerName: 'Y' }),
    ]);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r1.body.ticket.ticketNumber).not.toBe(r2.body.ticket.ticketNumber);
  });
});
