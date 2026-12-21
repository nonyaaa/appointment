import request from 'supertest';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { createUserSession, server } from './helpers/http.js';
import { apiFor, createTenant, expectStatus } from './helpers/config.js';
import {
  getZonedParts,
  isoDayOfWeek,
  localDateTimeToUtc,
} from '../src/common/time/timezone.js';

interface OpeningIntervalInput {
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

interface WorkingIntervalInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

interface SetupOptions {
  business?: Record<string, unknown>;
  slotStepMinutes?: number;
  branchTimezone?: string;
  openingHours?: OpeningIntervalInput[];
  service?: Record<string, unknown>;
  staffName?: string;
  workingHours?: WorkingIntervalInput[];
}

function availabilityPath(
  businessId: string,
  params: { branchId: string; serviceId: string; staffId?: string; from: string; to?: string },
): string {
  const query = new URLSearchParams();
  query.set('branchId', params.branchId);
  query.set('serviceId', params.serviceId);
  if (params.staffId) {
    query.set('staffId', params.staffId);
  }
  query.set('from', params.from);
  query.set('to', params.to ?? params.from);
  return `/api/v1/businesses/${businessId}/availability?${query.toString()}`;
}

describe('Availability engine and scheduling (e2e)', () => {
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

  async function setupBase(email: string, options: SetupOptions = {}) {
    const tenant = await createTenant(ctx, email, options.business ?? {});
    const api = apiFor(ctx, tenant.session.accessToken);
    const pathBase = `/api/v1/businesses/${tenant.business.id}`;

    if (options.slotStepMinutes !== undefined) {
      const patched = await api.patch(pathBase).send({ slotStepMinutes: options.slotStepMinutes });
      expectStatus(patched, 200, 'set slot step');
    }

    const branch = expectStatus(
      await api
        .post(`${pathBase}/branches`)
        .send({ name: 'Main Branch', ...(options.branchTimezone ? { timezone: options.branchTimezone } : {}) }),
      201,
      'create branch',
    ).body.branch;

    const service = expectStatus(
      await api.post(`${pathBase}/services`).send({ name: 'Haircut', durationMinutes: 45, ...(options.service ?? {}) }),
      201,
      'create service',
    ).body.service;
    expectStatus(
      await api.post(`${pathBase}/services/${service.id}/branches`).send({ branchId: branch.id }),
      201,
      'assign service',
    );

    if (options.openingHours) {
      expectStatus(
        await api.put(`${pathBase}/branches/${branch.id}/opening-hours`).send({ intervals: options.openingHours }),
        200,
        'set opening hours',
      );
    }

    const staff = expectStatus(
      await api.post(`${pathBase}/staff`).send({ name: options.staffName ?? 'Staff One' }),
      201,
      'create staff',
    ).body.staff;
    expectStatus(await api.post(`${pathBase}/staff/${staff.id}/branches`).send({ branchId: branch.id }), 201, 'assign staff');
    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/services`).send({ serviceId: service.id }),
      201,
      'qualify staff',
    );

    for (const entry of options.workingHours ?? []) {
      expectStatus(
        await api.post(`${pathBase}/staff/${staff.id}/working-hours`).send({ branchId: branch.id, ...entry }),
        201,
        'add working hours',
      );
    }

    return { tenant, api, pathBase, branch, service, staff };
  }

  it('generates UTC slots with local labels, gaps, breaks, and UTC time off', async () => {
    const { tenant, api, pathBase, branch, service, staff } = await setupBase('availability-main@example.com', {
      openingHours: [
        { dayOfWeek: 1, opensAt: '09:00', closesAt: '12:00' },
        { dayOfWeek: 1, opensAt: '13:00', closesAt: '17:00' },
      ],
      service: { durationMinutes: 45, preBufferMinutes: 0, postBufferMinutes: 0 },
      workingHours: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
        { dayOfWeek: 1, startTime: '13:00', endTime: '17:00' },
      ],
    });

    const monday = '2026-01-05';
    const first = await api.get(availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: monday }));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      businessId: tenant.business.id,
      branchId: branch.id,
      serviceId: service.id,
      staffId: null,
      timezone: 'Africa/Addis_Ababa',
      range: { from: monday, to: monday, days: 1 },
      appointmentConflictCheck: { implemented: true, note: expect.stringContaining('Shared-capacity') },
      summary: { totalSlots: 24, hasAvailability: true, eligibleStaffCount: 1, reasonCodes: [] },
      reasonCodes: [],
    });
    expect(first.body.service).toMatchObject({
      id: service.id,
      durationMinutes: 45,
      preBufferMinutes: 0,
      postBufferMinutes: 0,
      slotStepMinutes: 15,
    });

    const day = first.body.days[0];
    expect(day).toMatchObject({ date: monday, dayOfWeek: 1, closed: false, closureReason: null, holidayName: null });
    expect(day.slots).toHaveLength(24);
    expect(day.slots[0]).toMatchObject({
      start: '2026-01-05T06:00:00.000Z',
      end: '2026-01-05T06:45:00.000Z',
      localStart: '09:00',
      localEnd: '09:45',
      localDate: '2026-01-05',
      localEndDate: '2026-01-05',
      label: '09:00 - 09:45',
      staffIds: [staff.id],
      staff: [{ id: staff.id, name: 'Staff One' }],
    });
    const localStarts = day.slots.map((slot: { localStart: string }) => slot.localStart);
    expect(localStarts).toContain('11:15');
    expect(localStarts).not.toContain('11:30');
    expect(localStarts).toContain('13:00');
    expect(localStarts).toContain('16:15');
    expect(localStarts).not.toContain('16:30');
    expect(localStarts.filter((time: string) => time >= '11:30' && time < '13:00')).toHaveLength(0);

    const lastAfternoon = day.slots[day.slots.length - 1];
    expect(lastAfternoon).toMatchObject({
      start: '2026-01-05T13:15:00.000Z',
      end: '2026-01-05T14:00:00.000Z',
      localStart: '16:15',
      localEnd: '17:00',
    });

    // Recurring break: 10:00-10:30 local blocks slots overlapping it.
    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/breaks`).send({
        branchId: branch.id,
        dayOfWeek: 1,
        startTime: '10:00',
        endTime: '10:30',
        name: 'Morning break',
      }),
      201,
      'create break',
    );

    const withBreak = await api.get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: monday }),
    );
    expect(withBreak.status).toBe(200);
    expect(withBreak.body.summary.totalSlots).toBe(20);
    const morningAfterBreak = (withBreak.body.days[0].slots as Array<{ localStart: string }>)
      .map((slot) => slot.localStart)
      .filter((time) => time < '12:00');
    expect(morningAfterBreak).toEqual(['09:00', '09:15', '10:30', '10:45', '11:00', '11:15']);

    // UTC time off: 12:00Z-14:00Z is 15:00-17:00 local in Africa/Addis_Ababa.
    const timeOff = await api.post(`${pathBase}/staff/${staff.id}/time-off`).send({
      branchId: branch.id,
      startsAt: '2026-01-05T12:00:00.000Z',
      endsAt: '2026-01-05T14:00:00.000Z',
      reason: 'Appointment',
    });
    expectStatus(timeOff, 201, 'create time off');

    const withTimeOff = await api.get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: monday }),
    );
    expect(withTimeOff.status).toBe(200);
    expect(withTimeOff.body.summary.totalSlots).toBe(12);
    const afternoonAfterTimeOff = (withTimeOff.body.days[0].slots as Array<{ localStart: string }>)
      .map((slot) => slot.localStart)
      .filter((time) => time >= '12:00');
    expect(afternoonAfterTimeOff).toEqual(['13:00', '13:15', '13:30', '13:45', '14:00', '14:15']);
  });

  it('applies pre-buffer and post-buffer limits around a configurable slot step', async () => {
    const { tenant, pathBase, api, branch, service } = await setupBase('availability-buffer@example.com', {
      slotStepMinutes: 30,
      openingHours: [{ dayOfWeek: 1, opensAt: '09:00', closesAt: '12:00' }],
      service: { durationMinutes: 60, preBufferMinutes: 10, postBufferMinutes: 15 },
      workingHours: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }],
    });
    expectStatus(await api.get(`${pathBase}/services/${service.id}`), 200, 'service exists');

    const response = await api.get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-05' }),
    );
    expect(response.status).toBe(200);
    const slots = response.body.days[0].slots as Array<{ localStart: string; localEnd: string; start: string; end: string }>;
    expect(slots.map((slot) => slot.localStart)).toEqual(['09:30', '10:00', '10:30']);
    expect(slots[0]).toMatchObject({
      start: '2026-01-05T06:30:00.000Z',
      end: '2026-01-05T07:30:00.000Z',
      localStart: '09:30',
      localEnd: '10:30',
    });
    expect(response.body.service).toMatchObject({
      durationMinutes: 60,
      preBufferMinutes: 10,
      postBufferMinutes: 15,
      slotStepMinutes: 30,
    });
  });

  it('returns meaningful reason codes for missing assignments, eligibility, and inactive records', async () => {
    const tenant = await createTenant(ctx, 'availability-reasons@example.com');
    const api = apiFor(ctx, tenant.session.accessToken);
    const pathBase = `/api/v1/businesses/${tenant.business.id}`;
    const branch = expectStatus(
      await api.post(`${pathBase}/branches`).send({ name: 'Main' }),
      201,
      'create branch',
    ).body.branch;
    expectStatus(
      await api.put(`${pathBase}/branches/${branch.id}/opening-hours`).send({
        intervals: [
          { dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00' },
          { dayOfWeek: 2, opensAt: '09:00', closesAt: '17:00' },
        ],
      }),
      200,
      'opening hours',
    );
    const service = expectStatus(
      await api.post(`${pathBase}/services`).send({ name: 'Cut', durationMinutes: 30 }),
      201,
      'create service',
    ).body.service;

    const monday = '2026-01-05';
    const tuesday = '2026-01-06';
    const query = (from = monday, staffId?: string) =>
      api.get(availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from, staffId }));

    const unassigned = await query();
    expect(unassigned.status).toBe(200);
    expect(unassigned.body.summary).toMatchObject({ totalSlots: 0, hasAvailability: false, reasonCodes: expect.arrayContaining(['SERVICE_NOT_ASSIGNED_TO_BRANCH']) });
    expect(unassigned.body.days[0].slots).toEqual([]);
    expect(unassigned.body.days[0].reasonCodes).toContain('SERVICE_NOT_ASSIGNED_TO_BRANCH');

    expectStatus(
      await api.post(`${pathBase}/services/${service.id}/branches`).send({ branchId: branch.id }),
      201,
      'assign service',
    );
    const noStaff = await query();
    expect(noStaff.body.reasonCodes).toContain('NO_ELIGIBLE_STAFF');
    expect(noStaff.body.summary.reasonCodes).toContain('NO_ELIGIBLE_STAFF');

    const staff = expectStatus(
      await api.post(`${pathBase}/staff`).send({ name: 'Unqualified' }),
      201,
      'create staff',
    ).body.staff;
    expectStatus(await api.post(`${pathBase}/staff/${staff.id}/branches`).send({ branchId: branch.id }), 201, 'assign staff');

    const unqualified = await query();
    expect(unqualified.body.reasonCodes).toEqual(expect.arrayContaining(['NO_ELIGIBLE_STAFF', 'NO_QUALIFIED_STAFF']));

    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/services`).send({ serviceId: service.id }),
      201,
      'qualify staff',
    );
    const noHours = await query();
    expect(noHours.body.reasonCodes).toEqual(expect.arrayContaining(['NO_ELIGIBLE_STAFF', 'NO_STAFF_WORKING_HOURS']));

    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/working-hours`).send({
        branchId: branch.id,
        dayOfWeek: 2,
        startTime: '09:00',
        endTime: '12:00',
      }),
      201,
      'working hours Tuesday',
    );
    const wrongDay = await query(monday);
    expect(wrongDay.body.summary.totalSlots).toBe(0);
    expect(wrongDay.body.days[0].reasonCodes).toContain('NO_STAFF_WORKING_HOURS');

    const tuesdayResponse = await query(tuesday);
    expect(tuesdayResponse.body.summary.hasAvailability).toBe(true);
    expect(tuesdayResponse.body.summary.totalSlots).toBeGreaterThan(0);

    expectStatus(await api.post(`${pathBase}/services/${service.id}/deactivate`).send({}), 200, 'deactivate service');
    const inactiveService = await query(tuesday);
    expect(inactiveService.body.reasonCodes).toContain('SERVICE_INACTIVE');
    expect(inactiveService.body.summary.totalSlots).toBe(0);
    expectStatus(await api.post(`${pathBase}/services/${service.id}/activate`).send({}), 200, 'activate service');

    expectStatus(await api.post(`${pathBase}/branches/${branch.id}/deactivate`).send({}), 200, 'deactivate branch');
    const inactiveBranch = await query(tuesday);
    expect(inactiveBranch.body.reasonCodes).toContain('BRANCH_INACTIVE');
    expectStatus(await api.post(`${pathBase}/branches/${branch.id}/activate`).send({}), 200, 'activate branch');

    expectStatus(await api.post(`${pathBase}/staff/${staff.id}/deactivate`).send({}), 200, 'deactivate staff');
    const inactiveStaff = await query(tuesday);
    expect(inactiveStaff.body.reasonCodes).toEqual(expect.arrayContaining(['STAFF_INACTIVE', 'NO_ELIGIBLE_STAFF']));
    const inactiveStaffFiltered = await query(tuesday, staff.id);
    expect(inactiveStaffFiltered.body.reasonCodes).toEqual(
      expect.arrayContaining(['STAFF_INACTIVE', 'NO_ELIGIBLE_STAFF']),
    );
    expect(inactiveStaffFiltered.body.staffId).toBe(staff.id);
    expectStatus(await api.post(`${pathBase}/staff/${staff.id}/activate`).send({}), 200, 'activate staff');

    const unassignedStaff = expectStatus(
      await api.post(`${pathBase}/staff`).send({ name: 'Unassigned' }),
      201,
      'create unassigned staff',
    ).body.staff;
    const filteredUnassigned = await query(tuesday, unassignedStaff.id);
    expect(filteredUnassigned.body.reasonCodes).toEqual(
      expect.arrayContaining(['STAFF_NOT_ASSIGNED_TO_BRANCH', 'STAFF_NOT_QUALIFIED', 'NO_ELIGIBLE_STAFF']),
    );

    expectStatus(
      await api.put(`${pathBase}/branches/${branch.id}/opening-hours`).send({ intervals: [] }),
      200,
      'clear opening hours',
    );
    const noOpening = await query(tuesday);
    expect(noOpening.body.reasonCodes).toContain('BRANCH_HAS_NO_OPENING_HOURS');
    expect(noOpening.body.days[0]).toMatchObject({ closed: true, closureReason: 'NO_OPENING_HOURS', slots: [] });
  });

  it('handles holidays, closed days, multiple staff aggregation, staff filters, range limits, and tenant isolation', async () => {
    const { tenant, api, branch, service, staff } = await setupBase('availability-multi@example.com', {
      openingHours: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, opensAt: '09:00', closesAt: '11:00' })),
      service: { durationMinutes: 30, preBufferMinutes: 0, postBufferMinutes: 0 },
      workingHours: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '11:00' })),
    });
    const pathBase = `/api/v1/businesses/${tenant.business.id}`;

    const staff2 = expectStatus(
      await api.post(`${pathBase}/staff`).send({ name: 'Staff Two' }),
      201,
      'create staff 2',
    ).body.staff;
    expectStatus(await api.post(`${pathBase}/staff/${staff2.id}/branches`).send({ branchId: branch.id }), 201, 'assign staff 2');
    expectStatus(
      await api.post(`${pathBase}/staff/${staff2.id}/services`).send({ serviceId: service.id }),
      201,
      'qualify staff 2',
    );
    expectStatus(
      await api.post(`${pathBase}/staff/${staff2.id}/working-hours`).send({
        branchId: branch.id,
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '11:00',
      }),
      201,
      'working hours staff 2',
    );

    const holiday = await api.post(`${pathBase}/branches/${branch.id}/holidays`).send({
      date: '2026-01-06',
      name: 'Test Holiday',
    });
    expectStatus(holiday, 201, 'add holiday');

    const range = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        from: '2026-01-05',
        to: '2026-01-07',
      }),
    );
    expect(range.status).toBe(200);
    expect(range.body.range).toEqual({ from: '2026-01-05', to: '2026-01-07', days: 3 });
    expect(range.body.summary).toMatchObject({ totalSlots: 14, hasAvailability: true, eligibleStaffCount: 2 });
    expect(range.body.reasonCodes).toEqual([]);

    const [monday, tuesday, wednesday] = range.body.days;
    expect(monday.slots.map((slot: { localStart: string }) => slot.localStart)).toEqual([
      '09:00',
      '09:15',
      '09:30',
      '09:45',
      '10:00',
      '10:15',
      '10:30',
    ]);
    for (const slot of monday.slots as Array<{ staffIds: string[]; staff: Array<{ id: string; name: string }> }>) {
      expect(slot.staffIds.slice().sort()).toEqual([staff.id, staff2.id].sort());
      expect(slot.staff.map((item) => item.name).sort()).toEqual(['Staff One', 'Staff Two']);
    }
    expect(tuesday).toMatchObject({
      date: '2026-01-06',
      dayOfWeek: 2,
      closed: true,
      closureReason: 'BRANCH_HOLIDAY',
      holidayName: 'Test Holiday',
      slots: [],
      reasonCodes: ['BRANCH_HOLIDAY'],
    });
    expect(wednesday.slots).toHaveLength(7);

    const staffFiltered = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        staffId: staff.id,
        from: '2026-01-05',
      }),
    );
    expect(staffFiltered.status).toBe(200);
    expect(staffFiltered.body.staffId).toBe(staff.id);
    expect(staffFiltered.body.summary.eligibleStaffCount).toBe(1);
    for (const slot of staffFiltered.body.days[0].slots as Array<{ staffIds: string[] }>) {
      expect(slot.staffIds).toEqual([staff.id]);
    }

    // Sunday has no opening hours.
    const sunday = await api.get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-11' }),
    );
    expect(sunday.status).toBe(200);
    expect(sunday.body.summary.totalSlots).toBe(0);
    expect(sunday.body.days[0]).toMatchObject({
      closed: true,
      closureReason: 'NO_OPENING_HOURS',
      slots: [],
    });
    expect(sunday.body.reasonCodes).toContain('NO_OPENING_HOURS');

    const tooLong = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        from: '2026-01-01',
        to: '2026-02-01',
      }),
    );
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe('VALIDATION_ERROR');
    expect((tooLong.body.error.details as Array<{ field: string }>).map((item) => item.field)).toContain('to');

    const maxRange = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        from: '2026-01-01',
        to: '2026-01-31',
      }),
    );
    expect(maxRange.status).toBe(200);
    expect(maxRange.body.range.days).toBe(31);

    for (const invalidUrl of [
      `/api/v1/businesses/${tenant.business.id}/availability?branchId=${branch.id}&serviceId=${service.id}&from=2026-01-10&to=2026-01-05`,
      `/api/v1/businesses/${tenant.business.id}/availability?branchId=${branch.id}&serviceId=${service.id}&from=2026-02-30&to=2026-03-01`,
      `/api/v1/businesses/${tenant.business.id}/availability?serviceId=${service.id}&from=2026-01-05&to=2026-01-05`,
      `/api/v1/businesses/${tenant.business.id}/availability?branchId=${branch.id}&serviceId=${service.id}&from=2026-01-05&to=2026-01-05&extra=1`,
    ]) {
      const response = await api.get(invalidUrl);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const other = await createTenant(ctx, 'availability-other@example.com');
    const otherApi = apiFor(ctx, other.session.accessToken);
    const otherBranch = expectStatus(
      await otherApi.post(`/api/v1/businesses/${other.business.id}/branches`).send({ name: 'Other' }),
      201,
      'other branch',
    ).body.branch;
    const crossBranch = await otherApi.get(
      availabilityPath(other.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-05' }),
    );
    expect(crossBranch.status).toBe(404);
    expect(crossBranch.body.error.code).toBe('BRANCH_NOT_FOUND');

    const crossStaff = await otherApi.get(
      availabilityPath(other.business.id, {
        branchId: otherBranch.id,
        serviceId: service.id,
        staffId: staff.id,
        from: '2026-01-05',
      }),
    );
    expect(crossStaff.status).toBe(404);

    const foreignService = expectStatus(
      await otherApi.post(`/api/v1/businesses/${other.business.id}/services`).send({ name: 'Foreign', durationMinutes: 30 }),
      201,
      'foreign service',
    ).body.service;
    const ownWithForeignService = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: foreignService.id,
        from: '2026-01-05',
      }),
    );
    expect(ownWithForeignService.status).toBe(404);
    expect(ownWithForeignService.body.error.code).toBe('SERVICE_NOT_FOUND');
    const randomService = await api.get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: '00000000-0000-4000-8000-000000000000', from: '2026-01-05' }),
    );
    expect(randomService.status).toBe(404);
    expect(randomService.body.error.code).toBe('SERVICE_NOT_FOUND');

    // Roles: read access for receptionist and employee; outsiders get 404.
    const receptionist = await createUserSession(ctx, 'availability-receptionist@example.com');
    await ctx.prisma.businessMember.create({
      data: { businessId: tenant.business.id, userId: receptionist.userId, role: 'RECEPTIONIST' },
    });
    const receptionistRead = await apiFor(ctx, receptionist.accessToken).get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-05' }),
    );
    expect(receptionistRead.status).toBe(200);

    const outsider = await createUserSession(ctx, 'availability-outsider@example.com');
    const outsiderRead = await apiFor(ctx, outsider.accessToken).get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-05' }),
    );
    expect(outsiderRead.status).toBe(404);

    const unauthenticated = await request(server(ctx)).get(
      availabilityPath(tenant.business.id, { branchId: branch.id, serviceId: service.id, from: '2026-01-05' }),
    );
    expect(unauthenticated.status).toBe(401);
  });

  it('handles IANA timezones and daylight-saving transitions correctly', async () => {
    // Pure timezone conversion checks for America/New_York in 2026.
    expect(localDateTimeToUtc({ year: 2026, month: 3, day: 7, hour: 9, minute: 0 }, 'America/New_York').toISOString()).toBe(
      '2026-03-07T14:00:00.000Z',
    );
    expect(localDateTimeToUtc({ year: 2026, month: 3, day: 8, hour: 9, minute: 0 }, 'America/New_York').toISOString()).toBe(
      '2026-03-08T13:00:00.000Z',
    );
    expect(localDateTimeToUtc({ year: 2026, month: 10, day: 31, hour: 9, minute: 0 }, 'America/New_York').toISOString()).toBe(
      '2026-10-31T13:00:00.000Z',
    );
    expect(localDateTimeToUtc({ year: 2026, month: 11, day: 1, hour: 9, minute: 0 }, 'America/New_York').toISOString()).toBe(
      '2026-11-01T14:00:00.000Z',
    );
    // Spring-forward gap: 02:30 does not exist, so it shifts forward to 03:30 EDT.
    const gapInstant = localDateTimeToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York');
    expect(gapInstant.toISOString()).toBe('2026-03-08T07:30:00.000Z');
    expect(getZonedParts(gapInstant, 'America/New_York')).toMatchObject({ hour: 3, minute: 30 });
    // Fall-back ambiguity: 01:30 occurs twice; the earlier instant (EDT) is used.
    const ambiguous = localDateTimeToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, 'America/New_York');
    expect(ambiguous.toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(isoDayOfWeek('2026-01-05')).toBe(1);
    expect(isoDayOfWeek('2026-01-11')).toBe(7);

    const { tenant, api, branch, service } = await setupBase('availability-dst@example.com', {
      business: { timezone: 'America/New_York' },
      slotStepMinutes: 30,
      openingHours: [
        { dayOfWeek: 6, opensAt: '09:00', closesAt: '11:00' },
        { dayOfWeek: 7, opensAt: '01:00', closesAt: '04:00' },
        { dayOfWeek: 7, opensAt: '09:00', closesAt: '11:00' },
      ],
      service: { durationMinutes: 30, preBufferMinutes: 0, postBufferMinutes: 0 },
      workingHours: [
        { dayOfWeek: 6, startTime: '09:00', endTime: '11:00' },
        { dayOfWeek: 7, startTime: '01:00', endTime: '04:00' },
        { dayOfWeek: 7, startTime: '09:00', endTime: '11:00' },
      ],
    });
    expect(branch.timezone).toBe('America/New_York');

    const spring = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        from: '2026-03-07',
        to: '2026-03-08',
      }),
    );
    expect(spring.status).toBe(200);
    expect(spring.body.timezone).toBe('America/New_York');
    const springSaturday = spring.body.days[0];
    const springSunday = spring.body.days[1];
    expect(springSaturday.slots[0]).toMatchObject({
      start: '2026-03-07T14:00:00.000Z',
      localStart: '09:00',
      localEnd: '09:30',
      localDate: '2026-03-07',
    });
    expect((springSaturday.slots as Array<{ localStart: string }>).map((slot) => slot.localStart)).toEqual([
      '09:00',
      '09:30',
      '10:00',
      '10:30',
    ]);

    expect((springSunday.slots as Array<{ localStart: string }>).map((slot) => slot.localStart)).toEqual([
      '01:00',
      '01:30',
      '03:00',
      '03:30',
      '09:00',
      '09:30',
      '10:00',
      '10:30',
    ]);
    expect((springSunday.slots as Array<{ localStart: string }>).map((slot) => slot.localStart)).not.toContain('02:00');
    expect(springSunday.slots[0].start).toBe('2026-03-08T06:00:00.000Z');
    const springSundayNine = (springSunday.slots as Array<{ localStart: string; start: string }>).find(
      (slot) => slot.localStart === '09:00',
    );
    expect(springSundayNine?.start).toBe('2026-03-08T13:00:00.000Z');

    const fall = await api.get(
      availabilityPath(tenant.business.id, {
        branchId: branch.id,
        serviceId: service.id,
        from: '2026-10-31',
        to: '2026-11-01',
      }),
    );
    expect(fall.status).toBe(200);
    const fallSaturday = fall.body.days[0];
    const fallSunday = fall.body.days[1];
    expect(fallSaturday.slots[0]).toMatchObject({ start: '2026-10-31T13:00:00.000Z', localStart: '09:00' });
    const fallSundayNine = (fallSunday.slots as Array<{ localStart: string; start: string }>).find(
      (slot) => slot.localStart === '09:00',
    );
    expect(fallSundayNine?.start).toBe('2026-11-01T14:00:00.000Z');
    const fallSundayStarts = (fallSunday.slots as Array<{ start: string }>).map((slot) => slot.start);
    expect(fallSundayStarts).toContain('2026-11-01T05:00:00.000Z');
    expect(fallSundayStarts).toContain('2026-11-01T06:00:00.000Z');
    expect(fallSunday.slots).toHaveLength(12);
  });
});
