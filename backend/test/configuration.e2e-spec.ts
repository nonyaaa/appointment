import { randomUUID } from 'node:crypto';
import { BusinessRole } from '../src/generated/prisma/enums.js';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { createUserSession, server } from './helpers/http.js';
import { apiFor, createTenant, expectStatus } from './helpers/config.js';
import request from 'supertest';

describe('Business configuration: branches, services, staff, schedules, resources (e2e)', () => {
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

  async function createBranch(api: ReturnType<typeof apiFor>, businessId: string, body: Record<string, unknown> = {}) {
    const response = await api.post(`/api/v1/businesses/${businessId}/branches`).send({ name: 'Main Branch', ...body });
    return expectStatus(response, 201, 'create branch').body.branch as { id: string; timezone: string; isActive: boolean };
  }

  it('creates branches with business timezone defaults, validates IANA zones, and deactivates without deletion', async () => {
    const paris = await createTenant(ctx, 'paris-owner@example.com', { timezone: 'Europe/Paris' });
    const parisApi = apiFor(ctx, paris.session.accessToken);
    const base = `/api/v1/businesses/${paris.business.id}`;

    const branch = await createBranch(parisApi, paris.business.id, { name: '  Bole Branch  ', address: '  Road 1  ' });
    expect(branch).toMatchObject({
      name: 'Bole Branch',
      address: 'Road 1',
      timezone: 'Europe/Paris',
      isActive: true,
      openingHours: [],
      holidays: [],
    });
    expect((branch as unknown as { businessId: string }).businessId).toBe(paris.business.id);

    const badTimezone = await parisApi.post(`${base}/branches`).send({ name: 'Bad Branch', timezone: 'Mars/Phobos' });
    expect(badTimezone.status).toBe(400);
    expect(badTimezone.body.error.code).toBe('VALIDATION_ERROR');
    expect((badTimezone.body.error.details as Array<{ field: string }>).map((item) => item.field)).toContain('timezone');

    const clientField = await parisApi
      .post(`${base}/branches`)
      .send({ name: 'Sneaky', isActive: false, businessId: randomUUID() });
    expect(clientField.status).toBe(400);
    expect(clientField.body.error.code).toBe('VALIDATION_ERROR');

    // A business with the default timezone gives its branches Africa/Addis_Ababa.
    const addis = await createTenant(ctx, 'addis-owner@example.com');
    expect(addis.business.timezone).toBe('Africa/Addis_Ababa');
    const addisApi = apiFor(ctx, addis.session.accessToken);
    const addisBranch = await createBranch(addisApi, addis.business.id, { name: 'Addis Branch' });
    expect(addisBranch.timezone).toBe('Africa/Addis_Ababa');

    const emptyUpdate = await parisApi.patch(`${base}/branches/${branch.id}`).send({});
    expect(emptyUpdate.status).toBe(400);
    expect(emptyUpdate.body.error.code).toBe('VALIDATION_ERROR');

    const updated = await parisApi
      .patch(`${base}/branches/${branch.id}`)
      .send({ name: 'Renamed Branch', address: null, timezone: 'Europe/London' });
    expect(updated.status).toBe(200);
    expect(updated.body.branch).toMatchObject({ name: 'Renamed Branch', address: null, timezone: 'Europe/London' });

    const list = await parisApi.get(`${base}/branches`);
    expect(list.status).toBe(200);
    expect(list.body.branches).toHaveLength(1);

    const deactivated = await parisApi.post(`${base}/branches/${branch.id}/deactivate`).send({});
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.branch.isActive).toBe(false);
    expect(await ctx.prisma.branch.count({ where: { id: branch.id } })).toBe(1);

    const activated = await parisApi.post(`${base}/branches/${branch.id}/activate`).send({});
    expect(activated.status).toBe(200);
    expect(activated.body.branch.isActive).toBe(true);

    const audits = await ctx.prisma.auditLog.findMany({ where: { businessId: paris.business.id, entityType: 'branch' } });
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['branch.created', 'branch.updated', 'branch.deactivated', 'branch.activated']),
    );
  });

  it('configures multiple opening intervals and rejects invalid or overlapping intervals', async () => {
    const tenant = await createTenant(ctx, 'hours-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branch = await createBranch(api, tenant.business.id);

    const set = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [
        { dayOfWeek: 1, opensAt: '09:00', closesAt: '12:00' },
        { dayOfWeek: 1, opensAt: '13:00', closesAt: '17:00' },
        { dayOfWeek: 2, opensAt: '10:00', closesAt: '14:00' },
      ],
    });
    expect(set.status).toBe(200);
    expect(set.body.intervals).toHaveLength(3);
    expect(set.body.intervals.map((item: { dayOfWeek: number; opensAt: string }) => `${item.dayOfWeek}:${item.opensAt}`)).toEqual([
      '1:09:00',
      '1:13:00',
      '2:10:00',
    ]);

    const get = await api.get(`${base}/branches/${branch.id}/opening-hours`);
    expect(get.status).toBe(200);
    expect(get.body.intervals).toHaveLength(3);

    const reversed = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [{ dayOfWeek: 1, opensAt: '17:00', closesAt: '09:00' }],
    });
    expect(reversed.status).toBe(400);
    expect(reversed.body.error.code).toBe('VALIDATION_ERROR');

    const equal = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [{ dayOfWeek: 1, opensAt: '09:00', closesAt: '09:00' }],
    });
    expect(equal.status).toBe(400);

    const overlapping = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [
        { dayOfWeek: 1, opensAt: '09:00', closesAt: '13:00' },
        { dayOfWeek: 1, opensAt: '12:00', closesAt: '17:00' },
      ],
    });
    expect(overlapping.status).toBe(409);
    expect(overlapping.body.error.code).toBe('SCHEDULE_CONFLICT');

    const invalidDay = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [{ dayOfWeek: 8, opensAt: '09:00', closesAt: '17:00' }],
    });
    expect(invalidDay.status).toBe(400);

    const badFormat = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [{ dayOfWeek: 1, opensAt: '9am', closesAt: '17:00' }],
    });
    expect(badFormat.status).toBe(400);

    // Failed writes did not replace the stored valid intervals.
    const afterFailures = await api.get(`${base}/branches/${branch.id}/opening-hours`);
    expect(afterFailures.body.intervals).toHaveLength(3);

    // Adjacent intervals are allowed.
    const adjacent = await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
      intervals: [
        { dayOfWeek: 3, opensAt: '09:00', closesAt: '12:00' },
        { dayOfWeek: 3, opensAt: '12:00', closesAt: '17:00' },
      ],
    });
    expect(adjacent.status).toBe(200);
    expect(adjacent.body.intervals).toHaveLength(2);
  });

  it('manages branch holidays and rejects duplicates and invalid dates', async () => {
    const tenant = await createTenant(ctx, 'holiday-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branch = await createBranch(api, tenant.business.id);

    const added = await api.post(`${base}/branches/${branch.id}/holidays`).send({ date: '2026-01-07', name: 'Holiday' });
    expect(added.status).toBe(201);
    expect(added.body.holiday).toMatchObject({ date: '2026-01-07', name: 'Holiday' });

    const duplicate = await api.post(`${base}/branches/${branch.id}/holidays`).send({ date: '2026-01-07' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('BRANCH_HOLIDAY_EXISTS');

    const invalid = await api.post(`${base}/branches/${branch.id}/holidays`).send({ date: '2026-02-30' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const list = await api.get(`${base}/branches/${branch.id}/holidays`);
    expect(list.body.holidays).toHaveLength(1);

    const removed = await api.delete(`${base}/branches/${branch.id}/holidays/${added.body.holiday.id}`);
    expect(removed.status).toBe(204);
    expect((await api.get(`${base}/branches/${branch.id}/holidays`)).body.holidays).toHaveLength(0);
    expect((await api.delete(`${base}/branches/${branch.id}/holidays/${added.body.holiday.id}`)).status).toBe(404);
  });

  it('creates, updates, deactivates services, and assigns or removes branch availability', async () => {
    const tenant = await createTenant(ctx, 'service-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branchA = await createBranch(api, tenant.business.id, { name: 'Branch A' });
    const branchB = await createBranch(api, tenant.business.id, { name: 'Branch B' });

    const created = await api.post(`${base}/services`).send({
      name: '  Haircut  ',
      description: 'Wash and cut',
      durationMinutes: 45,
      preBufferMinutes: 5,
      postBufferMinutes: 10,
      priceAmount: 25000,
      currency: 'etb',
    });
    expect(created.status).toBe(201);
    const service = created.body.service;
    expect(service).toMatchObject({
      name: 'Haircut',
      description: 'Wash and cut',
      durationMinutes: 45,
      preBufferMinutes: 5,
      postBufferMinutes: 10,
      priceAmount: 25000,
      currency: 'ETB',
      isActive: true,
      branchIds: [],
    });

    const invalid = await api.post(`${base}/services`).send({ name: 'Bad', durationMinutes: 2 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const emptyPatch = await api.patch(`${base}/services/${service.id}`).send({});
    expect(emptyPatch.status).toBe(400);

    const patched = await api.patch(`${base}/services/${service.id}`).send({
      name: 'Premium Haircut',
      description: null,
      durationMinutes: 60,
      priceAmount: 30000,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.service).toMatchObject({
      name: 'Premium Haircut',
      description: null,
      durationMinutes: 60,
      priceAmount: 30000,
    });

    const assignA = await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branchA.id });
    expect(assignA.status).toBe(201);
    expect(assignA.body.branchIds).toEqual([branchA.id]);

    const assignAgain = await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branchA.id });
    expect(assignAgain.status).toBe(201);
    expect(assignAgain.body.branchIds).toEqual([branchA.id]);

    const assignB = await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branchB.id });
    expect(assignB.body.branchIds).toEqual([branchA.id, branchB.id]);

    const branches = await api.get(`${base}/services/${service.id}/branches`);
    expect(branches.status).toBe(200);
    expect(branches.body.branches.map((branch: { id: string }) => branch.id)).toEqual([branchA.id, branchB.id]);

    const removed = await api.delete(`${base}/services/${service.id}/branches/${branchA.id}`);
    expect(removed.status).toBe(204);
    const afterRemove = await api.get(`${base}/services/${service.id}`);
    expect(afterRemove.body.service.branchIds).toEqual([branchB.id]);

    expect((await api.delete(`${base}/services/${service.id}/branches/${branchA.id}`)).status).toBe(404);

    const deactivated = await api.post(`${base}/services/${service.id}/deactivate`).send({});
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.service.isActive).toBe(false);
    const activated = await api.post(`${base}/services/${service.id}/activate`).send({});
    expect(activated.body.service.isActive).toBe(true);

    const list = await api.get(`${base}/services`);
    expect(list.body.services).toHaveLength(1);
  });

  it('creates staff profiles, links existing users safely, and manages branch and service assignments', async () => {
    const tenant = await createTenant(ctx, 'staff-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branch = await createBranch(api, tenant.business.id);
    const service = expectStatus(
      await api.post(`${base}/services`).send({ name: 'Massage', durationMinutes: 60 }),
      201,
      'create service',
    ).body.service;

    const linkedUser = await createUserSession(ctx, 'linked-staff@example.com');
    const created = await api.post(`${base}/staff`).send({
      name: '  Sara Bekele  ',
      email: '  SARA@Example.com ',
      phone: '+251911234567',
      title: 'Senior Stylist',
      userId: linkedUser.userId,
    });
    expect(created.status).toBe(201);
    const staff = created.body.staff;
    expect(staff).toMatchObject({
      name: 'Sara Bekele',
      email: 'sara@example.com',
      phone: '+251911234567',
      title: 'Senior Stylist',
      userId: linkedUser.userId,
      isActive: true,
      branchIds: [],
      serviceIds: [],
    });

    const duplicateLink = await api.post(`${base}/staff`).send({ name: 'Other Staff', userId: linkedUser.userId });
    expect(duplicateLink.status).toBe(409);
    expect(duplicateLink.body.error.code).toBe('USER_ALREADY_LINKED_TO_STAFF');

    const missingUser = await api.post(`${base}/staff`).send({ name: 'Ghost Staff', userId: randomUUID() });
    expect(missingUser.status).toBe(422);
    expect(missingUser.body.error.code).toBe('INVALID_USER');

    const unlinked = await api.post(`${base}/staff`).send({ name: 'Unlinked Staff' });
    expect(unlinked.status).toBe(201);
    expect(unlinked.body.staff.userId).toBeNull();

    const emptyPatch = await api.patch(`${base}/staff/${staff.id}`).send({});
    expect(emptyPatch.status).toBe(400);

    const patched = await api.patch(`${base}/staff/${staff.id}`).send({
      name: 'Sara B.',
      email: null,
      title: 'Manager Stylist',
      userId: null,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.staff).toMatchObject({
      name: 'Sara B.',
      email: null,
      title: 'Manager Stylist',
      userId: null,
    });

    const assignBranch = await api.post(`${base}/staff/${staff.id}/branches`).send({ branchId: branch.id });
    expect(assignBranch.status).toBe(201);
    expect(assignBranch.body.branchIds).toEqual([branch.id]);
    const assignBranchAgain = await api.post(`${base}/staff/${staff.id}/branches`).send({ branchId: branch.id });
    expect(assignBranchAgain.body.branchIds).toEqual([branch.id]);

    const assignService = await api.post(`${base}/staff/${staff.id}/services`).send({ serviceId: service.id });
    expect(assignService.status).toBe(201);
    expect(assignService.body.serviceIds).toEqual([service.id]);

    const get = await api.get(`${base}/staff/${staff.id}`);
    expect(get.body.staff).toMatchObject({ branchIds: [branch.id], serviceIds: [service.id] });

    const deactivated = await api.post(`${base}/staff/${staff.id}/deactivate`).send({});
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.staff.isActive).toBe(false);
    expect(await ctx.prisma.staffProfile.count({ where: { id: staff.id } })).toBe(1);
    expect((await api.post(`${base}/staff/${staff.id}/activate`).send({})).body.staff.isActive).toBe(true);

    expect((await api.delete(`${base}/staff/${staff.id}/branches/${branch.id}`)).status).toBe(204);
    expect((await api.delete(`${base}/staff/${staff.id}/services/${service.id}`)).status).toBe(204);
    expect((await api.delete(`${base}/staff/${staff.id}/services/${service.id}`)).status).toBe(404);
    expect((await api.get(`${base}/staff`)).body.staff).toHaveLength(2);
  });

  it('validates weekly working hours, recurring breaks, time off, overlaps, and branch assignment', async () => {
    const tenant = await createTenant(ctx, 'schedule-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branch1 = await createBranch(api, tenant.business.id, { name: 'Branch 1' });
    const branch2 = await createBranch(api, tenant.business.id, { name: 'Branch 2' });
    const staff = expectStatus(
      await api.post(`${base}/staff`).send({ name: 'Dawit' }),
      201,
      'create staff',
    ).body.staff;
    expectStatus(await api.post(`${base}/staff/${staff.id}/branches`).send({ branchId: branch1.id }), 201, 'assign branch');

    const workingBase = `${base}/staff/${staff.id}/working-hours`;

    const morning = await api.post(workingBase).send({
      branchId: branch1.id,
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '12:00',
    });
    expect(morning.status).toBe(201);
    expect(morning.body.workingHour).toMatchObject({ branchId: branch1.id, dayOfWeek: 1, startTime: '09:00', endTime: '12:00' });

    const afternoon = await api.post(workingBase).send({
      branchId: branch1.id,
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '17:00',
    });
    expect(afternoon.status).toBe(201);

    const overlap = await api.post(workingBase).send({
      branchId: branch1.id,
      dayOfWeek: 1,
      startTime: '11:00',
      endTime: '13:00',
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('SCHEDULE_CONFLICT');

    const invalidOrder = await api.post(workingBase).send({
      branchId: branch1.id,
      dayOfWeek: 2,
      startTime: '17:00',
      endTime: '09:00',
    });
    expect(invalidOrder.status).toBe(400);
    expect(invalidOrder.body.error.code).toBe('VALIDATION_ERROR');

    const unassignedBranch = await api.post(workingBase).send({
      branchId: branch2.id,
      dayOfWeek: 2,
      startTime: '09:00',
      endTime: '12:00',
    });
    expect(unassignedBranch.status).toBe(422);
    expect(unassignedBranch.body.error.code).toBe('STAFF_NOT_ASSIGNED_TO_BRANCH');

    const clientTenantField = await api.post(workingBase).send({
      branchId: branch1.id,
      dayOfWeek: 3,
      startTime: '09:00',
      endTime: '12:00',
      businessId: randomUUID(),
    });
    expect(clientTenantField.status).toBe(400);

    // Update that overlaps another entry is rejected; valid update succeeds.
    const conflictingUpdate = await api.patch(`${workingBase}/${afternoon.body.workingHour.id}`).send({
      startTime: '11:30',
    });
    expect(conflictingUpdate.status).toBe(409);

    const invalidUpdate = await api.patch(`${workingBase}/${morning.body.workingHour.id}`).send({ endTime: '08:00' });
    expect(invalidUpdate.status).toBe(400);

    const validUpdate = await api.patch(`${workingBase}/${afternoon.body.workingHour.id}`).send({
      startTime: '12:00',
      endTime: '16:00',
    });
    expect(validUpdate.status).toBe(200);
    expect(validUpdate.body.workingHour).toMatchObject({ startTime: '12:00', endTime: '16:00' });

    const list = await api.get(`${workingBase}?branchId=${branch1.id}`);
    expect(list.status).toBe(200);
    expect(list.body.workingHours).toHaveLength(2);

    // Removing the staff-branch assignment is blocked while schedules exist.
    const removeInUse = await api.delete(`${base}/staff/${staff.id}/branches/${branch1.id}`);
    expect(removeInUse.status).toBe(409);
    expect(removeInUse.body.error.code).toBe('STAFF_BRANCH_IN_USE');

    // Breaks are local wall-clock intervals with the same assignment and overlap rules.
    const breaksBase = `${base}/staff/${staff.id}/breaks`;
    const lunch = await api.post(breaksBase).send({
      branchId: branch1.id,
      dayOfWeek: 1,
      startTime: '12:00',
      endTime: '12:30',
      name: 'Lunch',
    });
    expect(lunch.status).toBe(201);
    expect(lunch.body.break).toMatchObject({ startTime: '12:00', endTime: '12:30', name: 'Lunch' });

    const breakOverlap = await api.post(breaksBase).send({
      branchId: branch1.id,
      dayOfWeek: 1,
      startTime: '12:15',
      endTime: '12:45',
    });
    expect(breakOverlap.status).toBe(409);
    expect(breakOverlap.body.error.code).toBe('SCHEDULE_CONFLICT');

    expect(
      (
        await api.post(breaksBase).send({
          branchId: branch2.id,
          dayOfWeek: 1,
          startTime: '12:00',
          endTime: '12:30',
        })
      ).status,
    ).toBe(422);

    const breakUpdate = await api.patch(`${breaksBase}/${lunch.body.break.id}`).send({ endTime: '12:45', name: null });
    expect(breakUpdate.status).toBe(200);
    expect(breakUpdate.body.break).toMatchObject({ endTime: '12:45', name: null });

    // Time off uses UTC instants, normalizes offsets, and rejects overlaps.
    const timeOffBase = `${base}/staff/${staff.id}/time-off`;
    const timeOff = await api.post(timeOffBase).send({
      branchId: branch1.id,
      startsAt: '2026-01-05T08:00:00.000Z',
      endsAt: '2026-01-06T08:00:00.000Z',
      reason: 'Leave',
    });
    expect(timeOff.status).toBe(201);
    expect(timeOff.body.timeOff).toMatchObject({
      branchId: branch1.id,
      startsAt: '2026-01-05T08:00:00.000Z',
      endsAt: '2026-01-06T08:00:00.000Z',
      reason: 'Leave',
    });

    const offsetInput = await api.post(timeOffBase).send({
      branchId: branch1.id,
      startsAt: '2026-01-07T11:00:00+03:00',
      endsAt: '2026-01-07T15:00:00+03:00',
    });
    expect(offsetInput.status).toBe(201);
    expect(offsetInput.body.timeOff.startsAt).toBe('2026-01-07T08:00:00.000Z');
    expect(offsetInput.body.timeOff.endsAt).toBe('2026-01-07T12:00:00.000Z');

    const timeOffOverlap = await api.post(timeOffBase).send({
      branchId: branch1.id,
      startsAt: '2026-01-07T11:00:00.000Z',
      endsAt: '2026-01-07T13:00:00.000Z',
    });
    expect(timeOffOverlap.status).toBe(409);
    expect(timeOffOverlap.body.error.code).toBe('TIME_OFF_CONFLICT');

    const badOrder = await api.post(timeOffBase).send({
      branchId: branch1.id,
      startsAt: '2026-01-08T12:00:00.000Z',
      endsAt: '2026-01-08T12:00:00.000Z',
    });
    expect(badOrder.status).toBe(400);
    expect(badOrder.body.error.code).toBe('VALIDATION_ERROR');

    const missingZone = await api.post(timeOffBase).send({
      branchId: branch1.id,
      startsAt: '2026-01-08T12:00:00',
      endsAt: '2026-01-08T13:00:00',
    });
    expect(missingZone.status).toBe(400);

    const timeOffUpdate = await api.patch(`${timeOffBase}/${offsetInput.body.timeOff.id}`).send({
      startsAt: '2026-01-07T09:00:00.000Z',
      endsAt: '2026-01-07T10:00:00.000Z',
      reason: null,
    });
    expect(timeOffUpdate.status).toBe(200);
    expect(timeOffUpdate.body.timeOff).toMatchObject({
      startsAt: '2026-01-07T09:00:00.000Z',
      endsAt: '2026-01-07T10:00:00.000Z',
      reason: null,
    });

    expect((await api.get(timeOffBase)).body.timeOff).toHaveLength(2);
    expect((await api.delete(`${timeOffBase}/${offsetInput.body.timeOff.id}`)).status).toBe(204);
    expect((await api.get(timeOffBase)).body.timeOff).toHaveLength(1);

    expect((await api.delete(`${breaksBase}/${lunch.body.break.id}`)).status).toBe(204);
    expect((await api.delete(`${workingBase}/${afternoon.body.workingHour.id}`)).status).toBe(204);
    expect((await api.delete(`${workingBase}/${morning.body.workingHour.id}`)).status).toBe(204);
    expect((await api.get(workingBase)).body.workingHours).toHaveLength(0);

    // Cross-tenant references resolve as not found under the caller's business.
    const other = await createTenant(ctx, 'schedule-other@example.com');
    const otherApi = apiFor(ctx, other.session.accessToken);
    const otherBase = `/api/v1/businesses/${other.business.id}`;
    const otherBranch = await createBranch(otherApi, other.business.id);
    expect((await api.get(`${otherBase}/staff/${staff.id}/working-hours`)).status).toBe(404);
    expect(
      (
        await api.post(`${base}/staff/${staff.id}/working-hours`).send({
          branchId: otherBranch.id,
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api.post(`${base}/staff/${staff.id}/time-off`).send({
          branchId: otherBranch.id,
          startsAt: '2026-01-05T08:00:00.000Z',
          endsAt: '2026-01-05T09:00:00.000Z',
        })
      ).status,
    ).toBe(404);
    expect((await otherApi.get(`${base}/branches`)).status).toBe(404);
    expect((await otherApi.get(`${base}/staff/${staff.id}`)).status).toBe(404);
  });

  it('creates resources, preserves capacity modes, and validates service-branch resource assignments', async () => {
    const tenant = await createTenant(ctx, 'resource-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branchA = await createBranch(api, tenant.business.id, { name: 'Branch A' });
    const branchB = await createBranch(api, tenant.business.id, { name: 'Branch B' });
    const service = expectStatus(
      await api.post(`${base}/services`).send({ name: 'Facial', durationMinutes: 45 }),
      201,
      'create service',
    ).body.service;
    const unassignedService = expectStatus(
      await api.post(`${base}/services`).send({ name: 'Unassigned', durationMinutes: 30 }),
      201,
      'create unassigned service',
    ).body.service;
    expectStatus(await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branchA.id }), 201, 'assign A');
    expectStatus(await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branchB.id }), 201, 'assign B');

    const exclusive = await api.post(`${base}/resources`).send({
      name: '  Treatment Room 1  ',
      type: 'room',
      branchId: branchA.id,
    });
    expect(exclusive.status).toBe(201);
    const resource = exclusive.body.resource;
    expect(resource).toMatchObject({
      name: 'Treatment Room 1',
      type: 'room',
      branchId: branchA.id,
      capacityMode: 'EXCLUSIVE',
      capacity: 1,
      isActive: true,
      serviceBranches: [],
    });

    const badExclusive = await api.post(`${base}/resources`).send({
      name: 'Bad Exclusive',
      type: 'room',
      branchId: branchA.id,
      capacityMode: 'EXCLUSIVE',
      capacity: 2,
    });
    expect(badExclusive.status).toBe(400);
    expect(badExclusive.body.error.code).toBe('VALIDATION_ERROR');

    const shared = await api.post(`${base}/resources`).send({
      name: 'Shared Chairs',
      type: 'chair',
      branchId: branchA.id,
      capacityMode: 'SHARED_CAPACITY',
      capacity: 4,
    });
    expect(shared.status).toBe(201);
    expect(shared.body.resource).toMatchObject({ capacityMode: 'SHARED_CAPACITY', capacity: 4 });

    const resourceB = expectStatus(
      await api.post(`${base}/resources`).send({ name: 'Room B', type: 'room', branchId: branchB.id }),
      201,
      'create resource B',
    ).body.resource;

    const updated = await api.patch(`${base}/resources/${resource.id}`).send({ name: 'Room One', type: 'suite' });
    expect(updated.status).toBe(200);
    expect(updated.body.resource).toMatchObject({ name: 'Room One', type: 'suite' });

    const invalidCapacityUpdate = await api.patch(`${base}/resources/${resource.id}`).send({ capacity: 3 });
    expect(invalidCapacityUpdate.status).toBe(400);
    expect(invalidCapacityUpdate.body.error.code).toBe('VALIDATION_ERROR');

    const becomeShared = await api.patch(`${base}/resources/${resource.id}`).send({
      capacityMode: 'SHARED_CAPACITY',
      capacity: 3,
    });
    expect(becomeShared.status).toBe(200);
    expect(becomeShared.body.resource).toMatchObject({ capacityMode: 'SHARED_CAPACITY', capacity: 3 });
    const backToExclusive = await api.patch(`${base}/resources/${resource.id}`).send({
      capacityMode: 'EXCLUSIVE',
      capacity: 1,
    });
    expect(backToExclusive.status).toBe(200);

    const assign = await api.post(`${base}/resources/${resource.id}/service-branches`).send({
      serviceId: service.id,
      branchId: branchA.id,
    });
    expect(assign.status).toBe(201);
    expect(assign.body.assignment).toEqual({ resourceId: resource.id, serviceId: service.id, branchId: branchA.id });

    const assignAgain = await api.post(`${base}/resources/${resource.id}/service-branches`).send({
      serviceId: service.id,
      branchId: branchA.id,
    });
    expect(assignAgain.status).toBe(201);
    expect((await api.get(`${base}/resources/${resource.id}/service-branches`)).body.assignments).toHaveLength(1);

    const branchMismatch = await api.post(`${base}/resources/${resource.id}/service-branches`).send({
      serviceId: service.id,
      branchId: branchB.id,
    });
    expect(branchMismatch.status).toBe(422);
    expect(branchMismatch.body.error.code).toBe('RESOURCE_BRANCH_MISMATCH');

    const serviceNotAssigned = await api.post(`${base}/resources/${resourceB.id}/service-branches`).send({
      serviceId: unassignedService.id,
      branchId: branchB.id,
    });
    expect(serviceNotAssigned.status).toBe(422);
    expect(serviceNotAssigned.body.error.code).toBe('SERVICE_NOT_ASSIGNED_TO_BRANCH');

    // Moving a resource with assignments is blocked.
    expectStatus(
      await api.post(`${base}/resources/${resourceB.id}/service-branches`).send({
        serviceId: service.id,
        branchId: branchB.id,
      }),
      201,
      'assign resource B',
    );
    const moveBlocked = await api.patch(`${base}/resources/${resourceB.id}`).send({ branchId: branchA.id });
    expect(moveBlocked.status).toBe(409);
    expect(moveBlocked.body.error.code).toBe('RESOURCE_HAS_SERVICE_ASSIGNMENTS');

    // Removing the service from the branch cascades its resource assignments.
    expect((await api.delete(`${base}/services/${service.id}/branches/${branchA.id}`)).status).toBe(204);
    expect((await api.get(`${base}/resources/${resource.id}/service-branches`)).body.assignments).toHaveLength(0);

    const moved = await api.patch(`${base}/resources/${resource.id}`).send({ branchId: branchB.id });
    expect(moved.status).toBe(200);
    expect(moved.body.resource.branchId).toBe(branchB.id);

    const deactivated = await api.post(`${base}/resources/${resource.id}/deactivate`).send({});
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.resource.isActive).toBe(false);
    expect((await api.post(`${base}/resources/${resource.id}/activate`).send({})).body.resource.isActive).toBe(true);

    const other = await createTenant(ctx, 'resource-other@example.com');
    const otherApi = apiFor(ctx, other.session.accessToken);
    const otherBase = `/api/v1/businesses/${other.business.id}`;
    expect((await otherApi.get(`${base}/resources`)).status).toBe(404);
    expect((await otherApi.get(`${base}/resources/${resource.id}`)).status).toBe(404);
  });

  it('enforces OWNER/MANAGER write access and member read access for all configuration resources', async () => {
    const tenant = await createTenant(ctx, 'role-config-owner@example.com');
    const ownerApi = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;
    const branch = await createBranch(ownerApi, tenant.business.id);
    const service = expectStatus(
      await ownerApi.post(`${base}/services`).send({ name: 'Basic', durationMinutes: 30 }),
      201,
      'create service',
    ).body.service;
    const staff = expectStatus(
      await ownerApi.post(`${base}/staff`).send({ name: 'Staff One' }),
      201,
      'create staff',
    ).body.staff;
    const resource = expectStatus(
      await ownerApi.post(`${base}/resources`).send({ name: 'Room', type: 'room', branchId: branch.id }),
      201,
      'create resource',
    ).body.resource;

    const roleApis: Array<{ role: BusinessRole; api: ReturnType<typeof apiFor> }> = [];
    for (const role of [BusinessRole.MANAGER, BusinessRole.RECEPTIONIST, BusinessRole.EMPLOYEE]) {
      const user = await createUserSession(ctx, `${role.toLowerCase()}-config@example.com`);
      await ctx.prisma.businessMember.create({
        data: { businessId: tenant.business.id, userId: user.userId, role },
      });
      roleApis.push({ role, api: apiFor(ctx, user.accessToken) });
    }

    const managerApi = roleApis.find((entry) => entry.role === BusinessRole.MANAGER)!.api;
    expect((await managerApi.post(`${base}/branches`).send({ name: 'Manager Branch' })).status).toBe(201);
    expect((await managerApi.post(`${base}/services`).send({ name: 'Manager Service', durationMinutes: 30 })).status).toBe(201);
    expect((await managerApi.post(`${base}/staff`).send({ name: 'Manager Staff' })).status).toBe(201);
    expect(
      (
        await managerApi.post(`${base}/resources`).send({
          name: 'Manager Room',
          type: 'room',
          branchId: branch.id,
        })
      ).status,
    ).toBe(201);
    expect((await managerApi.patch(`${base}/branches/${branch.id}`).send({ name: 'Manager Updated' })).status).toBe(200);
    expect(
      (await managerApi.put(`${base}/branches/${branch.id}/opening-hours`).send({ intervals: [] })).status,
    ).toBe(200);

    for (const { role, api } of roleApis) {
      // All business members can read configuration and schedules.
      expect((await api.get(`${base}/branches`)).status).toBe(200);
      expect((await api.get(`${base}/branches/${branch.id}/opening-hours`)).status).toBe(200);
      expect((await api.get(`${base}/services`)).status).toBe(200);
      expect((await api.get(`${base}/staff`)).status).toBe(200);
      expect((await api.get(`${base}/staff/${staff.id}/working-hours`)).status).toBe(200);
      expect((await api.get(`${base}/staff/${staff.id}/breaks`)).status).toBe(200);
      expect((await api.get(`${base}/staff/${staff.id}/time-off`)).status).toBe(200);
      expect((await api.get(`${base}/resources`)).status).toBe(200);
      expect((await api.get(`${base}/resources/${resource.id}`)).status).toBe(200);

      if (role === BusinessRole.MANAGER) {
        continue;
      }

      // Receptionists and employees cannot modify configuration.
      const attempts = [
        await api.post(`${base}/branches`).send({ name: 'Forbidden Branch' }),
        await api.patch(`${base}/branches/${branch.id}`).send({ name: 'Forbidden' }),
        await api.put(`${base}/branches/${branch.id}/opening-hours`).send({ intervals: [] }),
        await api.post(`${base}/branches/${branch.id}/holidays`).send({ date: '2026-01-07' }),
        await api.post(`${base}/services`).send({ name: 'Forbidden', durationMinutes: 30 }),
        await api.patch(`${base}/services/${service.id}`).send({ name: 'Forbidden' }),
        await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branch.id }),
        await api.post(`${base}/staff`).send({ name: 'Forbidden' }),
        await api.patch(`${base}/staff/${staff.id}`).send({ name: 'Forbidden' }),
        await api.post(`${base}/staff/${staff.id}/working-hours`).send({
          branchId: branch.id,
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
        }),
        await api.post(`${base}/resources`).send({ name: 'Forbidden', type: 'room', branchId: branch.id }),
        await api.post(`${base}/resources/${resource.id}/deactivate`).send({}),
        await api.post(`${base}/publish`).send({}),
        await api.post(`${base}/unpublish`).send({}),
      ];
      for (const attempt of attempts) {
        expect(attempt.status).toBe(403);
        expect(attempt.body.error.code).toBe('FORBIDDEN');
      }
    }

    const outsider = await createUserSession(ctx, 'outsider-config@example.com');
    const outsiderApi = apiFor(ctx, outsider.accessToken);
    for (const path of [
      `${base}/branches`,
      `${base}/services`,
      `${base}/staff`,
      `${base}/resources`,
      `${base}/branches/${branch.id}`,
      `${base}/readiness`,
    ]) {
      const response = await outsiderApi.get(path);
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('BUSINESS_NOT_FOUND');
    }
    expect((await outsiderApi.post(`${base}/branches`).send({ name: 'Outsider' })).status).toBe(404);
  });

  it('checks readiness and only publishes a fully configured business', async () => {
    const tenant = await createTenant(ctx, 'readiness-owner@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const base = `/api/v1/businesses/${tenant.business.id}`;

    const initial = await api.get(`${base}/readiness`);
    expect(initial.status).toBe(200);
    expect(initial.body).toMatchObject({ businessId: tenant.business.id, ready: false, bestBranchId: null, branches: [] });
    expect(initial.body.missing).toEqual(
      expect.arrayContaining([
        'ACTIVE_BRANCH',
        'BRANCH_OPENING_HOURS',
        'ACTIVE_SERVICE_ASSIGNED',
        'QUALIFIED_ACTIVE_STAFF',
        'STAFF_WORKING_HOURS',
      ]),
    );

    const earlyPublish = await api.post(`${base}/publish`).send({});
    expect(earlyPublish.status).toBe(422);
    expect(earlyPublish.body.error.code).toBe('BUSINESS_NOT_READY');
    expect(earlyPublish.body.error.details.missing).toContain('ACTIVE_BRANCH');
    expect((await api.get(`${base}`)).body.business).toMatchObject({ isPublished: false, publishedAt: null });

    const branch = await createBranch(api, tenant.business.id);
    expect((await api.get(`${base}/readiness`)).body.missing).toContain('BRANCH_OPENING_HOURS');

    expectStatus(
      await api.put(`${base}/branches/${branch.id}/opening-hours`).send({
        intervals: [{ dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00' }],
      }),
      200,
      'set opening hours',
    );
    expect((await api.get(`${base}/readiness`)).body.missing).toContain('ACTIVE_SERVICE_ASSIGNED');

    const service = expectStatus(
      await api.post(`${base}/services`).send({ name: 'Cut', durationMinutes: 30 }),
      201,
      'create service',
    ).body.service;
    expectStatus(await api.post(`${base}/services/${service.id}/branches`).send({ branchId: branch.id }), 201, 'assign service');
    expect((await api.get(`${base}/readiness`)).body.missing).toContain('QUALIFIED_ACTIVE_STAFF');

    const staff = expectStatus(
      await api.post(`${base}/staff`).send({ name: 'Qualified Staff' }),
      201,
      'create staff',
    ).body.staff;
    expectStatus(await api.post(`${base}/staff/${staff.id}/branches`).send({ branchId: branch.id }), 201, 'assign staff');
    expectStatus(await api.post(`${base}/staff/${staff.id}/services`).send({ serviceId: service.id }), 201, 'qualify staff');
    expect((await api.get(`${base}/readiness`)).body.missing).toContain('STAFF_WORKING_HOURS');

    expectStatus(
      await api.post(`${base}/staff/${staff.id}/working-hours`).send({
        branchId: branch.id,
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '17:00',
      }),
      201,
      'working hours',
    );

    const ready = await api.get(`${base}/readiness`);
    expect(ready.status).toBe(200);
    expect(ready.body).toMatchObject({
      ready: true,
      bestBranchId: branch.id,
      missing: [],
    });
    expect(ready.body.checks.every((item: { ready: boolean }) => item.ready)).toBe(true);

    const published = await api.post(`${base}/publish`).send({});
    expect(published.status).toBe(200);
    expect(published.body.business.isPublished).toBe(true);
    expect(published.body.business.publishedAt).toEqual(expect.any(String));
    const publishedAt = published.body.business.publishedAt;

    const publishAgain = await api.post(`${base}/publish`).send({});
    expect(publishAgain.status).toBe(200);
    expect(publishAgain.body.business.publishedAt).toBe(publishedAt);

    const unpublish = await api.post(`${base}/unpublish`).send({});
    expect(unpublish.status).toBe(200);
    expect(unpublish.body.business).toMatchObject({ isPublished: false, publishedAt: null });

    expect((await api.post(`${base}/unpublish`).send({})).status).toBe(200);

    const publishAudits = await ctx.prisma.auditLog.findMany({
      where: { businessId: tenant.business.id, entityType: 'business' },
      orderBy: { createdAt: 'asc' },
    });
    expect(publishAudits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['business.published', 'business.unpublished']),
    );

    // Deactivating the only qualified staff blocks readiness and publishing again.
    expectStatus(await api.post(`${base}/staff/${staff.id}/deactivate`).send({}), 200, 'deactivate staff');
    const notReady = await api.get(`${base}/readiness`);
    expect(notReady.body.ready).toBe(false);
    expect(notReady.body.missing).toEqual(
      expect.arrayContaining(['QUALIFIED_ACTIVE_STAFF', 'STAFF_WORKING_HOURS']),
    );
    const blockedPublish = await api.post(`${base}/publish`).send({});
    expect(blockedPublish.status).toBe(422);
    expect(blockedPublish.body.error.code).toBe('BUSINESS_NOT_READY');

    // Readiness and business details are not public catalog endpoints.
    const unauthenticatedReadiness = await request(server(ctx)).get(`${base}/readiness`);
    expect(unauthenticatedReadiness.status).toBe(401);
    const unauthenticatedBusiness = await request(server(ctx)).get(`${base}`);
    expect(unauthenticatedBusiness.status).toBe(401);
    const unauthenticatedList = await request(server(ctx)).get('/api/v1/businesses');
    expect(unauthenticatedList.status).toBe(401);
  });
});
