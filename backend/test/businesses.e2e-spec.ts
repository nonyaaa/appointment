import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { BusinessRole } from '../src/generated/prisma/enums.js';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { createUserSession, server, TEST_PASSWORD } from './helpers/http.js';

describe('Business onboarding and authorization (e2e)', () => {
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

  function postBusiness(accessToken: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
    const req = request(server(ctx))
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${accessToken}`);
    for (const [name, value] of Object.entries(headers)) {
      req.set(name, value);
    }
    return req.send(body);
  }

  it('creates the business, OWNER membership, and audit entry in one transaction', async () => {
    const owner = await createUserSession(ctx, 'owner@example.com', TEST_PASSWORD, 'Owner');

    const response = await postBusiness(
      owner.accessToken,
      { name: '  Glow Salon  ' },
      { 'X-Request-Id': 'business-create-0001' },
    );

    expect(response.status).toBe(201);
    const business = response.body.business;
    expect(business).toMatchObject({
      name: 'Glow Salon',
      role: 'OWNER',
      timezone: 'Africa/Addis_Ababa',
      bookingConfirmationMode: 'AUTO_CONFIRM',
      categoryId: null,
    });
    expect(business.slug).toMatch(/^glow-salon-[0-9a-f]{6}$/);

    const dbBusiness = await ctx.prisma.business.findUniqueOrThrow({
      where: { id: business.id },
      include: { members: true },
    });
    expect(dbBusiness.createdByUserId).toBe(owner.userId);
    expect(dbBusiness.members).toHaveLength(1);
    expect(dbBusiness.members[0]).toMatchObject({ userId: owner.userId, role: 'OWNER' });

    const audits = await ctx.prisma.auditLog.findMany({ where: { businessId: business.id } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'business.created',
      actorUserId: owner.userId,
      entityType: 'business',
      entityId: business.id,
      requestId: 'business-create-0001',
    });
  });

  it('accepts a valid IANA timezone and category, and rejects invalid ones', async () => {
    const owner = await createUserSession(ctx, 'clinic-owner@example.com');
    const category = await ctx.prisma.category.create({ data: { name: 'Health', slug: 'health' } });

    const created = await postBusiness(owner.accessToken, {
      name: 'City Clinic',
      timezone: 'Europe/Paris',
      categoryId: category.id,
    });
    expect(created.status).toBe(201);
    expect(created.body.business.timezone).toBe('Europe/Paris');
    expect(created.body.business.categoryId).toBe(category.id);

    const badTimezone = await postBusiness(owner.accessToken, { name: 'Bad Timezone', timezone: 'Mars/Phobos' });
    expect(badTimezone.status).toBe(400);
    expect(badTimezone.body.error.code).toBe('VALIDATION_ERROR');
    const fields = (badTimezone.body.error.details as Array<{ field: string }>).map((issue) => issue.field);
    expect(fields).toContain('timezone');

    const missingCategory = await postBusiness(owner.accessToken, {
      name: 'Missing Category',
      categoryId: randomUUID(),
    });
    expect(missingCategory.status).toBe(422);
    expect(missingCategory.body.error.code).toBe('INVALID_CATEGORY');

    expect(await ctx.prisma.business.count()).toBe(1);
    expect(await ctx.prisma.businessMember.count()).toBe(1);
  });

  it('does not accept client-supplied ownerId, role, or businessId', async () => {
    const owner = await createUserSession(ctx, 'sneaky@example.com');
    const other = await createUserSession(ctx, 'other@example.com');

    const response = await postBusiness(owner.accessToken, {
      name: 'Sneaky Biz',
      role: 'OWNER',
      ownerId: other.userId,
      businessId: randomUUID(),
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    const fields = (response.body.error.details as Array<{ field: string }>).map((issue) => issue.field);
    expect(fields).toEqual(expect.arrayContaining(['role', 'ownerId', 'businessId']));

    expect(await ctx.prisma.business.count()).toBe(0);
    expect(await ctx.prisma.businessMember.count()).toBe(0);
  });

  it('replays the original response for a repeated Idempotency-Key and rejects body changes', async () => {
    const owner = await createUserSession(ctx, 'idempotent@example.com');
    const key = 'create-business-idem-0001';

    const first = await postBusiness(owner.accessToken, { name: 'Idem Salon' }, { 'Idempotency-Key': key });
    expect(first.status).toBe(201);
    expect(first.headers['idempotency-replayed']).toBeUndefined();

    const second = await postBusiness(owner.accessToken, { name: 'Idem Salon' }, { 'Idempotency-Key': key });
    expect(second.status).toBe(201);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);

    expect(await ctx.prisma.business.count()).toBe(1);
    expect(await ctx.prisma.businessMember.count()).toBe(1);
    expect(await ctx.prisma.auditLog.count()).toBe(1);

    const conflict = await postBusiness(owner.accessToken, { name: 'Different Salon' }, { 'Idempotency-Key': key });
    expect(conflict.status).toBe(422);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await ctx.prisma.business.count()).toBe(1);

    const record = await ctx.prisma.idempotencyKey.findFirstOrThrow({ where: { key } });
    expect(record.resourceId).toBe(first.body.business.id);

    const invalidKey = await postBusiness(owner.accessToken, { name: 'Bad Key Salon' }, { 'Idempotency-Key': 'bad key' });
    expect(invalidKey.status).toBe(400);
    expect(invalidKey.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
    expect(await ctx.prisma.business.count()).toBe(1);
  });

  it('handles concurrent requests with the same Idempotency-Key without duplicates', async () => {
    const owner = await createUserSession(ctx, 'idempotent-race@example.com');
    const key = 'create-business-race-0001';

    const [first, second] = await Promise.all([
      postBusiness(owner.accessToken, { name: 'Race Salon' }, { 'Idempotency-Key': key }),
      postBusiness(owner.accessToken, { name: 'Race Salon' }, { 'Idempotency-Key': key }),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.business.id).toBe(second.body.business.id);
    const replayedFlags = [
      first.headers['idempotency-replayed'],
      second.headers['idempotency-replayed'],
    ];
    expect(replayedFlags.filter((flag) => flag === 'true')).toHaveLength(1);
    expect(replayedFlags.filter((flag) => flag === undefined)).toHaveLength(1);
    expect(await ctx.prisma.business.count()).toBe(1);
    expect(await ctx.prisma.businessMember.count()).toBe(1);
    expect(await ctx.prisma.auditLog.count()).toBe(1);
  });

  it('lists, gets, and updates businesses; audit entries record changed fields', async () => {
    const owner = await createUserSession(ctx, 'editor@example.com');
    const first = (await postBusiness(owner.accessToken, { name: 'First Business' })).body.business;
    const second = (await postBusiness(owner.accessToken, { name: 'Second Business' })).body.business;
    const category = await ctx.prisma.category.create({ data: { name: 'Beauty', slug: 'beauty' } });

    const list = await request(server(ctx))
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.businesses).toHaveLength(2);
    expect(list.body.businesses.map((item: { id: string }) => item.id).sort()).toEqual([first.id, second.id].sort());
    for (const item of list.body.businesses as Array<{ role: string }>) {
      expect(item.role).toBe('OWNER');
    }

    const get = await request(server(ctx))
      .get(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(get.status).toBe(200);
    expect(get.body.business).toMatchObject({ id: first.id, role: 'OWNER' });

    const patch = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Request-Id', 'business-update-0001')
      .send({
        name: 'First Business Updated',
        timezone: 'Europe/London',
        categoryId: category.id,
        slotStepMinutes: 30,
        maxAdvanceDays: 90,
      });
    expect(patch.status).toBe(200);
    expect(patch.body.business).toMatchObject({
      name: 'First Business Updated',
      timezone: 'Europe/London',
      categoryId: category.id,
      slotStepMinutes: 30,
      maxAdvanceDays: 90,
      role: 'OWNER',
    });

    const clearCategory = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ categoryId: null });
    expect(clearCategory.status).toBe(200);
    expect(clearCategory.body.business.categoryId).toBeNull();

    const audits = await ctx.prisma.auditLog.findMany({
      where: { businessId: first.id, action: 'business.updated' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({
      actorUserId: owner.userId,
      entityType: 'business',
      entityId: first.id,
      requestId: 'business-update-0001',
      metadata: { fields: ['categoryId', 'maxAdvanceDays', 'name', 'slotStepMinutes', 'timezone'] },
    });

    const empty = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const forbiddenField = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ bookingConfirmationMode: 'MANUAL_APPROVAL' });
    expect(forbiddenField.status).toBe(400);
    expect(forbiddenField.body.error.code).toBe('VALIDATION_ERROR');

    const nullNumber = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ slotStepMinutes: null });
    expect(nullNumber.status).toBe(400);

    const outOfRange = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ slotStepMinutes: 1 });
    expect(outOfRange.status).toBe(400);

    const badTimezone = await request(server(ctx))
      .patch(`/api/v1/businesses/${first.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ timezone: 'Not/AZone' });
    expect(badTimezone.status).toBe(400);
  });

  it('denies cross-business access for members of another business', async () => {
    const alice = await createUserSession(ctx, 'alice-tenant@example.com');
    const bob = await createUserSession(ctx, 'bob-tenant@example.com');
    const aliceBusiness = (await postBusiness(alice.accessToken, { name: 'Alice Studio' })).body.business;
    const bobBusiness = (await postBusiness(bob.accessToken, { name: 'Bob Studio' })).body.business;

    const bobGetsAlice = await request(server(ctx))
      .get(`/api/v1/businesses/${aliceBusiness.id}`)
      .set('Authorization', `Bearer ${bob.accessToken}`);
    expect(bobGetsAlice.status).toBe(404);
    expect(bobGetsAlice.body.error.code).toBe('BUSINESS_NOT_FOUND');
    expect(JSON.stringify(bobGetsAlice.body)).not.toContain('Alice');

    const bobPatchesAlice = await request(server(ctx))
      .patch(`/api/v1/businesses/${aliceBusiness.id}`)
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .send({ name: 'Hijacked' });
    expect(bobPatchesAlice.status).toBe(404);

    const aliceAfter = await ctx.prisma.business.findUniqueOrThrow({ where: { id: aliceBusiness.id } });
    expect(aliceAfter.name).toBe('Alice Studio');

    const bobList = await request(server(ctx))
      .get('/api/v1/businesses')
      .set('Authorization', `Bearer ${bob.accessToken}`);
    expect(bobList.status).toBe(200);
    expect(bobList.body.businesses.map((item: { id: string }) => item.id)).toEqual([bobBusiness.id]);

    const randomBusiness = await request(server(ctx))
      .get(`/api/v1/businesses/${randomUUID()}`)
      .set('Authorization', `Bearer ${bob.accessToken}`);
    expect(randomBusiness.status).toBe(404);

    const invalidBusinessId = await request(server(ctx))
      .get('/api/v1/businesses/not-a-uuid')
      .set('Authorization', `Bearer ${bob.accessToken}`);
    expect(invalidBusinessId.status).toBe(404);

    const unauthenticated = await request(server(ctx)).get(`/api/v1/businesses/${aliceBusiness.id}`);
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('enforces database membership roles for business settings updates', async () => {
    const owner = await createUserSession(ctx, 'role-owner@example.com');
    const business = (await postBusiness(owner.accessToken, { name: 'Role Test Business' })).body.business;

    const roles: BusinessRole[] = [BusinessRole.MANAGER, BusinessRole.RECEPTIONIST, BusinessRole.EMPLOYEE];
    for (const role of roles) {
      const email = `${role.toLowerCase()}-role@example.com`;
      const member = await createUserSession(ctx, email);
      await ctx.prisma.businessMember.create({
        data: { businessId: business.id, userId: member.userId, role },
      });

      const get = await request(server(ctx))
        .get(`/api/v1/businesses/${business.id}`)
        .set('Authorization', `Bearer ${member.accessToken}`);
      expect(get.status).toBe(200);
      expect(get.body.business.role).toBe(role);

      const patch = await request(server(ctx))
        .patch(`/api/v1/businesses/${business.id}`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({ name: `${role} Rename` });
      expect(patch.status).toBe(403);
      expect(patch.body.error.code).toBe('FORBIDDEN');
    }

    const ownerPatch = await request(server(ctx))
      .patch(`/api/v1/businesses/${business.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Owner Rename' });
    expect(ownerPatch.status).toBe(200);
    expect(ownerPatch.body.business.name).toBe('Owner Rename');

    const outsider = await createUserSession(ctx, 'role-outsider@example.com');
    const outsiderGet = await request(server(ctx))
      .get(`/api/v1/businesses/${business.id}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(outsiderGet.status).toBe(404);
  });

  it('serves the seeded categories list publicly', async () => {
    await ctx.prisma.category.createMany({
      data: [
        { name: 'Beauty', slug: 'beauty' },
        { name: 'Automotive', slug: 'automotive' },
      ],
    });

    const response = await request(server(ctx)).get('/api/v1/categories');
    expect(response.status).toBe(200);
    expect(response.body.categories.map((category: { name: string }) => category.name)).toEqual([
      'Automotive',
      'Beauty',
    ]);
  });

  it('searches published businesses by service and branch and returns active branch summaries', async () => {
    const owner = await createUserSession(ctx, 'discovery@example.com');
    const created = await postBusiness(owner.accessToken, { name: 'Hidden Spa' });
    const business = created.body.business;
    await ctx.prisma.business.update({ where: { id: business.id }, data: { publishedAt: new Date() } });
    await ctx.prisma.branch.create({
      data: { businessId: business.id, name: 'Kazanchis Branch', address: 'Kazanchis Road', isActive: true },
    });
    await ctx.prisma.branch.create({
      data: { businessId: business.id, name: 'Closed Branch', address: 'Nowhere', isActive: false },
    });
    await ctx.prisma.service.create({
      data: { businessId: business.id, name: 'Aromatherapy Facial', durationMinutes: 45, isActive: true },
    });

    const byService = await request(server(ctx)).get('/api/v1/public/businesses?q=aromatherapy');
    expect(byService.status).toBe(200);
    const fromService = byService.body.businesses.find((item: any) => item.name === 'Hidden Spa');
    expect(fromService).toBeTruthy();
    expect(fromService.branches).toEqual([
      expect.objectContaining({ name: 'Kazanchis Branch', address: 'Kazanchis Road' }),
    ]);

    const byAddress = await request(server(ctx)).get('/api/v1/public/businesses?q=kazanchis');
    expect(byAddress.body.businesses.map((item: any) => item.name)).toContain('Hidden Spa');

    const missing = await request(server(ctx)).get('/api/v1/public/businesses?q=no-such-service-xyz');
    expect(missing.body.businesses).toHaveLength(0);
  });
});
