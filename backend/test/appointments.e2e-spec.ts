import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import { REDACT_PATHS } from '../src/common/logging/logger.factory.js';
import { isoDayOfWeek } from '../src/common/time/timezone.js';
import { NotificationOutboxService } from '../src/notifications/notification-outbox.service.js';
import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { createUserSession, server, TEST_PASSWORD } from './helpers/http.js';
import { apiFor, expectStatus, createTenant } from './helpers/config.js';
import {
  authBook,
  fetchDayAvailability,
  guestBook,
  localSlot,
  nextFutureLocalDate,
  setupBooking,
  targetFor,
} from './helpers/booking.js';

const REFERENCE_PATTERN = /^APT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{4}-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{4}$/;

describe('Appointments (e2e)', () => {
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
    ctx.emailControl.fail = false;
    ctx.emailControl.failReason = undefined;
  });

  // -------------------------------------------------------------------------
  // Booking creation
  // -------------------------------------------------------------------------

  it('creates an authenticated booking with snapshots, history, audit, and confirmation', async () => {
    const setup = await setupBooking(ctx, 'auth-booking-owner@example.com');
    const customer = await createUserSession(ctx, 'auth-customer@example.com', TEST_PASSWORD, 'Customer Name');
    const startsAt = localSlot(setup.date, '09:00');

    const response = await authBook(
      ctx,
      customer.accessToken,
      targetFor(setup, startsAt, { customerNotes: 'First visit' }),
    );
    expect(response.status).toBe(201);
    const appointment = response.body.appointment;

    expect(appointment).toMatchObject({
      status: 'CONFIRMED',
      isGuest: false,
      customerUserId: customer.userId,
      businessId: setup.tenant.business.id,
      branchId: setup.branch.id,
      serviceId: setup.service.id,
      staffId: setup.staff.id,
      timezone: 'Africa/Addis_Ababa',
      localStartDate: setup.date,
      localStartTime: '09:00',
      localEndTime: '10:00',
      branch: { id: setup.branch.id, name: 'Main Branch' },
      service: {
        id: setup.service.id,
        name: 'Consultation',
        durationMinutes: 60,
        preBufferMinutes: 0,
        postBufferMinutes: 0,
        priceAmount: 25000,
        currency: 'ETB',
      },
      staff: { id: setup.staff.id, name: 'Staff One' },
      customer: {
        name: 'Customer Name',
        email: 'auth-customer@example.com',
        phone: null,
        notes: 'First visit',
      },
      resources: [],
      cancelledAt: null,
      completedAt: null,
      noShowAt: null,
    });
    expect(appointment.bookingReference).toMatch(REFERENCE_PATTERN);
    expect(appointment.startsAt).toBe(startsAt);
    expect(appointment.endsAt).toBe(new Date(new Date(startsAt).getTime() + 60 * 60_000).toISOString());
    expect(appointment.occupiedStartsAt).toBe(startsAt);
    expect(appointment.occupiedEndsAt).toBe(appointment.endsAt);
    expect(response.body.managementToken).toBeUndefined();

    const row = await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
    expect(row.isGuest).toBe(false);
    expect(row.managementTokenHash).toBeNull();
    expect(row.branchName).toBe('Main Branch');
    expect(row.serviceName).toBe('Consultation');

    const audits = await ctx.prisma.auditLog.findMany({
      where: { businessId: setup.tenant.business.id, action: 'appointment.created' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      entityType: 'appointment',
      entityId: appointment.id,
      actorUserId: customer.userId,
    });

    const history = await ctx.prisma.appointmentHistory.findMany({ where: { appointmentId: appointment.id } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      event: 'CREATED',
      fromStatus: null,
      toStatus: 'CONFIRMED',
      actorType: 'CUSTOMER',
      actorUserId: customer.userId,
    });

    const outbox = await ctx.prisma.notificationOutbox.findMany({ where: { appointmentId: appointment.id, eventType: 'APPOINTMENT_CONFIRMED' } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      eventType: 'APPOINTMENT_CONFIRMED',
      recipientEmail: 'auth-customer@example.com',
      status: 'SENT',
      attempts: 1,
    });
    expect(JSON.stringify(outbox[0]!.payload)).toContain(appointment.bookingReference);
    const confirmationEmails = ctx.emails.filter(
      (message) =>
        message.to === 'auth-customer@example.com' &&
        message.subject.includes(appointment.bookingReference),
    );
    expect(confirmationEmails).toHaveLength(1);

    // Reference lookup works for the owning customer and for business members.
    const customerApi = apiFor(ctx, customer.accessToken);
    const byReference = await customerApi.get(
      `/api/v1/appointments/reference/${appointment.bookingReference}`,
    );
    expect(byReference.status).toBe(200);
    expect(byReference.body.appointment.id).toBe(appointment.id);

    const list = await customerApi.get('/api/v1/appointments/me');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(list.body.appointments.map((item: { id: string }) => item.id)).toEqual([appointment.id]);

    const ownerByReference = await setup.api.get(
      `/api/v1/appointments/reference/${appointment.bookingReference}`,
    );
    expect(ownerByReference.status).toBe(200);
  });

  it('requires sign-in to book and rejects guest booking fields', async () => {
    const setup = await setupBooking(ctx, 'auth-required-owner@example.com');
    const startsAt = localSlot(setup.date, '09:00');
    const target = targetFor(setup, startsAt, { customerNotes: 'Window seat' });

    const anonymous = await request(server(ctx))
      .post('/api/v1/appointments')
      .send({ ...target, guestName: 'Guest Person', guestEmail: 'guest-person@example.com' });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
    expect(await ctx.prisma.appointment.count()).toBe(0);

    const customer = await createUserSession(ctx, 'customer-booker@example.com', TEST_PASSWORD, 'Customer Booker');
    const withGuestFields = await request(server(ctx))
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ ...target, guestName: 'Guest Person', guestEmail: 'guest-person@example.com' });
    expect(withGuestFields.status).toBe(400);
    expect(withGuestFields.body.error.code).toBe('VALIDATION_ERROR');

    // Guest management routes are removed; managing a booking needs sign-in.
    const guestLookup = await request(server(ctx)).get('/api/v1/appointments/guest/APT-0000-0000');
    expect(guestLookup.status).toBe(404);

    const booked = await request(server(ctx))
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send(target);
    expect(booked.status).toBe(201);
    expect(booked.body.managementToken).toBeUndefined();
    expect(booked.body.appointment).toMatchObject({
      isGuest: false,
      customerUserId: customer.userId,
      status: 'CONFIRMED',
      customer: {
        name: 'Customer Booker',
        email: 'customer-booker@example.com',
        notes: 'Window seat',
      },
    });
    const row = await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: booked.body.appointment.id } });
    expect(row.isGuest).toBe(false);
    expect(row.managementTokenHash).toBeNull();
  });

  it('rejects invalid service, branch, staff, and tenant combinations', async () => {
    const setupA = await setupBooking(ctx, 'combo-a@example.com');
    const setupB = await setupBooking(ctx, 'combo-b@example.com');
    const startsAt = localSlot(setupA.date, '09:00');

    const foreignBranch = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { branchId: setupB.branch.id }),
    );
    expect(foreignBranch.status).toBe(404);
    expect(foreignBranch.body.error.code).toBe('BRANCH_NOT_FOUND');

    const foreignService = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { serviceId: setupB.service.id }),
    );
    expect(foreignService.status).toBe(404);
    expect(foreignService.body.error.code).toBe('SERVICE_NOT_FOUND');

    const foreignStaff = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { staffId: setupB.staff.id }),
    );
    expect(foreignStaff.status).toBe(404);
    expect(foreignStaff.body.error.code).toBe('STAFF_NOT_FOUND');

    const unknownBusiness = await guestBook(ctx, {
      businessId: randomUUID(),
      branchId: setupA.branch.id,
      serviceId: setupA.service.id,
      startsAt,
    });
    expect(unknownBusiness.status).toBe(404);
    expect(unknownBusiness.body.error.code).toBe('BUSINESS_NOT_FOUND');

    // Service exists but is not assigned to the branch.
    const unassignedService = expectStatus(
      await setupA.api
        .post(`${setupA.pathBase}/services`)
        .send({ name: 'Unassigned Service', durationMinutes: 30 }),
      201,
      'create unassigned service',
    ).body.service;
    const serviceNotOnBranch = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { serviceId: unassignedService.id }),
    );
    expect(serviceNotOnBranch.status).toBe(422);
    expect(serviceNotOnBranch.body.error.code).toBe('SERVICE_NOT_ASSIGNED_TO_BRANCH');

    // Staff assigned to the branch but not qualified for the service.
    const unqualifiedStaff = expectStatus(
      await setupA.api.post(`${setupA.pathBase}/staff`).send({ name: 'Unqualified Staff' }),
      201,
      'create unqualified staff',
    ).body.staff;
    expectStatus(
      await setupA.api
        .post(`${setupA.pathBase}/staff/${unqualifiedStaff.id}/branches`)
        .send({ branchId: setupA.branch.id }),
      201,
      'assign unqualified staff',
    );
    const notQualified = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { staffId: unqualifiedStaff.id }),
    );
    expect(notQualified.status).toBe(422);
    expect(notQualified.body.error.code).toBe('STAFF_NOT_QUALIFIED');

    // Staff qualified but not assigned to the branch.
    const unassignedStaff = expectStatus(
      await setupA.api.post(`${setupA.pathBase}/staff`).send({ name: 'Unassigned Staff' }),
      201,
      'create unassigned staff',
    ).body.staff;
    expectStatus(
      await setupA.api
        .post(`${setupA.pathBase}/staff/${unassignedStaff.id}/services`)
        .send({ serviceId: setupA.service.id }),
      201,
      'qualify unassigned staff',
    );
    const notAssigned = await guestBook(
      ctx,
      targetFor(setupA, startsAt, { staffId: unassignedStaff.id }),
    );
    expect(notAssigned.status).toBe(422);
    expect(notAssigned.body.error.code).toBe('STAFF_NOT_ASSIGNED_TO_BRANCH');

    expect(await ctx.prisma.appointment.count()).toBe(0);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(0);
  });

  it('rejects inactive branch, service, staff, manual-approval businesses, and missing eligible staff', async () => {
    const setup = await setupBooking(ctx, 'inactive-config@example.com');
    const startsAt = localSlot(setup.date, '09:00');

    expectStatus(
      await setup.api.post(`${setup.pathBase}/branches/${setup.branch.id}/deactivate`).send({}),
      200,
      'deactivate branch',
    );
    const inactiveBranch = await guestBook(ctx, targetFor(setup, startsAt));
    expect(inactiveBranch.status).toBe(422);
    expect(inactiveBranch.body.error.code).toBe('BRANCH_INACTIVE');
    expectStatus(
      await setup.api.post(`${setup.pathBase}/branches/${setup.branch.id}/activate`).send({}),
      200,
      'activate branch',
    );

    expectStatus(
      await setup.api.post(`${setup.pathBase}/services/${setup.service.id}/deactivate`).send({}),
      200,
      'deactivate service',
    );
    const inactiveService = await guestBook(ctx, targetFor(setup, startsAt));
    expect(inactiveService.status).toBe(422);
    expect(inactiveService.body.error.code).toBe('SERVICE_INACTIVE');
    expectStatus(
      await setup.api.post(`${setup.pathBase}/services/${setup.service.id}/activate`).send({}),
      200,
      'activate service',
    );

    expectStatus(
      await setup.api.post(`${setup.pathBase}/staff/${setup.staff.id}/deactivate`).send({}),
      200,
      'deactivate staff',
    );
    const explicitInactive = await guestBook(
      ctx,
      targetFor(setup, startsAt, { staffId: setup.staff.id }),
    );
    expect(explicitInactive.status).toBe(422);
    expect(explicitInactive.body.error.code).toBe('STAFF_INACTIVE');

    const noEligible = await guestBook(ctx, targetFor(setup, startsAt));
    expect(noEligible.status).toBe(422);
    expect(noEligible.body.error.code).toBe('NO_ELIGIBLE_STAFF');
    expectStatus(
      await setup.api.post(`${setup.pathBase}/staff/${setup.staff.id}/activate`).send({}),
      200,
      'activate staff',
    );

    await ctx.prisma.business.update({
      where: { id: setup.tenant.business.id },
      data: { bookingConfirmationMode: 'MANUAL_APPROVAL' },
    });
    const manualApproval = await guestBook(ctx, targetFor(setup, startsAt));
    expect(manualApproval.status).toBe(422);
    expect(manualApproval.body.error.code).toBe('MANUAL_APPROVAL_NOT_SUPPORTED');
    await ctx.prisma.business.update({
      where: { id: setup.tenant.business.id },
      data: { bookingConfirmationMode: 'AUTO_CONFIRM' },
    });

    expect(await ctx.prisma.appointment.count()).toBe(0);
  });

  it('rejects invalid, past, and out-of-window appointment times and request validation errors', async () => {
    const setup = await setupBooking(ctx, 'invalid-times@example.com');

    const past = await guestBook(
      ctx,
      targetFor(setup, new Date(Date.now() - 3_600_000).toISOString()),
    );
    expect(past.status).toBe(422);
    expect(past.body.error.code).toBe('APPOINTMENT_IN_PAST');

    expectStatus(
      await setup.api.patch(setup.pathBase).send({ minNoticeMinutes: 1440 }),
      200,
      'set min notice',
    );
    const tooSoon = await guestBook(
      ctx,
      targetFor(setup, new Date(Date.now() + 30 * 60_000).toISOString()),
    );
    expect(tooSoon.status).toBe(422);
    expect(tooSoon.body.error.code).toBe('MIN_NOTICE_NOT_MET');
    expectStatus(
      await setup.api.patch(setup.pathBase).send({ minNoticeMinutes: 0 }),
      200,
      'reset min notice',
    );

    expectStatus(
      await setup.api.patch(setup.pathBase).send({ maxAdvanceDays: 7 }),
      200,
      'set max advance',
    );
    const farDate = nextFutureLocalDate(3, setup.branch.timezone);
    const tooFar = await guestBook(ctx, targetFor(setup, localSlot(farDate, '09:00')));
    expect(tooFar.status).toBe(422);
    expect(tooFar.body.error.code).toBe('BEYOND_BOOKING_WINDOW');
    expectStatus(
      await setup.api.patch(setup.pathBase).send({ maxAdvanceDays: 60 }),
      200,
      'reset max advance',
    );

    const outsideHours = await guestBook(
      ctx,
      targetFor(setup, localSlot(setup.date, '20:00')),
    );
    expect(outsideHours.status).toBe(409);
    expect(outsideHours.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(outsideHours.body.error.details).toMatchObject({ reason: 'NOT_AVAILABLE' });

    const offGrid = await guestBook(ctx, targetFor(setup, localSlot(setup.date, '09:10')));
    expect(offGrid.status).toBe(409);
    expect(offGrid.body.error.code).toBe('SLOT_UNAVAILABLE');

    const holiday = expectStatus(
      await setup.api
        .post(`${setup.pathBase}/branches/${setup.branch.id}/holidays`)
        .send({ date: setup.date, name: 'Closed Day' }),
      201,
      'add holiday',
    ).body.holiday;
    const onHoliday = await guestBook(ctx, targetFor(setup, localSlot(setup.date, '09:00')));
    expect(onHoliday.status).toBe(409);
    expect(onHoliday.body.error.code).toBe('SLOT_UNAVAILABLE');
    expectStatus(
      await setup.api.delete(
        `${setup.pathBase}/branches/${setup.branch.id}/holidays/${holiday.id}`,
      ),
      204,
      'remove holiday',
    );

    const badInstant = await guestBook(ctx, {
      ...targetFor(setup, localSlot(setup.date, '09:00')),
      startsAt: '2026-12-28',
    });
    expect(badInstant.status).toBe(400);
    expect(badInstant.body.error.code).toBe('VALIDATION_ERROR');

    const anonymous = await request(server(ctx))
      .post('/api/v1/appointments')
      .send({
        businessId: setup.tenant.business.id,
        branchId: setup.branch.id,
        serviceId: setup.service.id,
        startsAt: localSlot(setup.date, '09:00'),
      });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');

    const customer = await createUserSession(ctx, 'no-guest-fields@example.com');
    const guestFieldsWithAuth = await authBook(
      ctx,
      customer.accessToken,
      targetFor(setup, localSlot(setup.date, '09:00')),
    ).send({
      ...targetFor(setup, localSlot(setup.date, '09:00')),
      guestName: 'Not Allowed',
      guestEmail: 'not-allowed@example.com',
    });
    expect(guestFieldsWithAuth.status).toBe(400);
    expect(guestFieldsWithAuth.body.error.code).toBe('VALIDATION_ERROR');

    expect(await ctx.prisma.appointment.count()).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Scheduling, buffers, resources, availability recalculation
  // -------------------------------------------------------------------------

  it('prevents same-staff double booking and allows adjacent, different-staff, and different-business bookings', async () => {
    const setup = await setupBooking(ctx, 'double-booking@example.com', { extraStaff: true });
    const t0900 = localSlot(setup.date, '09:00');
    const t0930 = localSlot(setup.date, '09:30');
    const t1000 = localSlot(setup.date, '10:00');

    const first = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff.id }),
      { email: 'first-guest@example.com' },
    );
    expect(first.status).toBe(201);

    const overlapping = await guestBook(
      ctx,
      targetFor(setup, t0930, { staffId: setup.staff.id }),
      { email: 'second-guest@example.com' },
    );
    expect(overlapping.status).toBe(409);
    expect(overlapping.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(overlapping.body.error.details).toMatchObject({ reason: 'STAFF_CONFLICT' });

    const adjacent = await guestBook(
      ctx,
      targetFor(setup, t1000, { staffId: setup.staff.id }),
      { email: 'third-guest@example.com' },
    );
    expect(adjacent.status).toBe(201);

    const differentStaff = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff2!.id }),
      { email: 'fourth-guest@example.com' },
    );
    expect(differentStaff.status).toBe(201);

    const setupB = await setupBooking(ctx, 'double-booking-other-biz@example.com');
    const otherBusiness = await guestBook(
      ctx,
      targetFor(setupB, localSlot(setupB.date, '09:00')),
      { email: 'other-biz-guest@example.com' },
    );
    expect(otherBusiness.status).toBe(201);

    expect(await ctx.prisma.appointment.count()).toBe(4);
    expect(
      await ctx.prisma.appointment.count({ where: { internal: true } as never }).catch(() => 0),
    ).toBe(0);
  });

  it('enforces service duration and pre/post buffers in availability and booking', async () => {
    // Post-buffer: 09:00 booking occupies 09:00-10:15.
    const postSetup = await setupBooking(ctx, 'post-buffer@example.com', {
      staffName: 'Post Buffer Staff',
      service: { preBufferMinutes: 0, postBufferMinutes: 15 },
    });
    const p0900 = localSlot(postSetup.date, '09:00');
    const p1000 = localSlot(postSetup.date, '10:00');
    const p1015 = localSlot(postSetup.date, '10:15');

    const postBooked = await guestBook(ctx, targetFor(postSetup, p0900));
    expect(postBooked.status).toBe(201);
    expect(postBooked.body.appointment).toMatchObject({
      startsAt: p0900,
      endsAt: p1000,
      occupiedStartsAt: p0900,
      occupiedEndsAt: p1015,
      service: { durationMinutes: 60, preBufferMinutes: 0, postBufferMinutes: 15 },
    });

    const duringPostBuffer = await guestBook(ctx, targetFor(postSetup, p1000));
    expect(duringPostBuffer.status).toBe(409);
    expect(duringPostBuffer.body.error.details).toMatchObject({ reason: 'STAFF_CONFLICT' });

    const afterPostBuffer = await guestBook(ctx, targetFor(postSetup, p1015), {
      email: 'post-adjacent@example.com',
    });
    expect(afterPostBuffer.status).toBe(201);

    // Pre-buffer: first bookable slot is 09:15 with occupied start 09:00.
    const preSetup = await setupBooking(ctx, 'pre-buffer@example.com', {
      staffName: 'Pre Buffer Staff',
      service: { preBufferMinutes: 15, postBufferMinutes: 0 },
    });
    const pre0915 = localSlot(preSetup.date, '09:15');
    const pre1000 = localSlot(preSetup.date, '10:00');
    const pre1015 = localSlot(preSetup.date, '10:15');
    const pre1030 = localSlot(preSetup.date, '10:30');

    const tooEarly = await guestBook(ctx, targetFor(preSetup, localSlot(preSetup.date, '09:00')));
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.details).toMatchObject({ reason: 'NOT_AVAILABLE' });

    const preBooked = await guestBook(ctx, targetFor(preSetup, pre0915), {
      email: 'pre-first@example.com',
    });
    expect(preBooked.status).toBe(201);
    expect(preBooked.body.appointment).toMatchObject({
      startsAt: pre0915,
      endsAt: localSlot(preSetup.date, '10:15'),
      occupiedStartsAt: localSlot(preSetup.date, '09:00'),
      occupiedEndsAt: localSlot(preSetup.date, '10:15'),
    });

    // 10:15 nominally starts at 10:15, but its pre-buffer begins at 10:00 and overlaps.
    const overlappingPreBuffer = await guestBook(
      ctx,
      targetFor(preSetup, pre1015),
      { email: 'pre-conflict@example.com' },
    );
    expect(overlappingPreBuffer.status).toBe(409);
    expect(overlappingPreBuffer.body.error.details).toMatchObject({ reason: 'STAFF_CONFLICT' });

    const afterPreBuffer = await guestBook(ctx, targetFor(preSetup, pre1030), {
      email: 'pre-adjacent@example.com',
    });
    expect(afterPreBuffer.status).toBe(201);
    expect(afterPreBuffer.body.appointment.occupiedStartsAt).toBe(pre1015);
    expect(afterPreBuffer.body.appointment.startsAt).toBe(pre1030);
    expect(pre1000).toBe(localSlot(preSetup.date, '10:00'));
  });

  it('allocates exclusive resources and prevents overlapping exclusive-resource use', async () => {
    const setup = await setupBooking(ctx, 'resources@example.com', {
      extraStaff: true,
      resourceCount: 1,
    });
    const t0900 = localSlot(setup.date, '09:00');
    const t1000 = localSlot(setup.date, '10:00');
    const resource1 = setup.resources[0]!;

    const first = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff.id }),
      { email: 'res-first@example.com' },
    );
    expect(first.status).toBe(201);
    expect(first.body.appointment.resources).toHaveLength(1);
    expect(first.body.appointment.resources[0]).toMatchObject({
      resourceId: resource1.id,
      resourceName: 'Room 1',
      occupiedStartsAt: t0900,
      occupiedEndsAt: localSlot(setup.date, '10:00'),
      releasedAt: null,
    });

    const otherStaffBlocked = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff2!.id }),
      { email: 'res-second@example.com' },
    );
    expect(otherStaffBlocked.status).toBe(409);
    expect(otherStaffBlocked.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(otherStaffBlocked.body.error.details).toMatchObject({ reason: 'RESOURCE_CONFLICT' });

    const laterSlot = await guestBook(
      ctx,
      targetFor(setup, t1000, { staffId: setup.staff2!.id }),
      { email: 'res-later@example.com' },
    );
    expect(laterSlot.status).toBe(201);
    expect(laterSlot.body.appointment.resources[0].resourceId).toBe(resource1.id);

    // A second exclusive resource frees the 09:00 slot for the other staff member.
    const resource2 = expectStatus(
      await setup.api
        .post(`${setup.pathBase}/resources`)
        .send({ name: 'Room 2', type: 'room', branchId: setup.branch.id }),
      201,
      'create resource 2',
    ).body.resource;
    expectStatus(
      await setup.api
        .post(`${setup.pathBase}/resources/${resource2.id}/service-branches`)
        .send({ serviceId: setup.service.id, branchId: setup.branch.id }),
      201,
      'assign resource 2',
    );
    const withSecondResource = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff2!.id }),
      { email: 'res-third@example.com' },
    );
    expect(withSecondResource.status).toBe(201);
    expect(withSecondResource.body.appointment.resources[0].resourceId).toBe(resource2.id);

    const allocations = await ctx.prisma.appointmentResource.findMany({
      where: { businessId: setup.tenant.business.id, releasedAt: null },
    });
    expect(allocations).toHaveLength(3);
  });

  it('respects exclusive-resource buffers and recalculates availability during booking', async () => {
    const resourceSetup = await setupBooking(ctx, 'resource-buffer@example.com', {
      extraStaff: true,
      resourceCount: 1,
      service: { preBufferMinutes: 0, postBufferMinutes: 15 },
    });
    const r0900 = localSlot(resourceSetup.date, '09:00');
    const r1000 = localSlot(resourceSetup.date, '10:00');
    const r1015 = localSlot(resourceSetup.date, '10:15');

    const booked = await guestBook(
      ctx,
      targetFor(resourceSetup, r0900, { staffId: resourceSetup.staff.id }),
      { email: 'resbuf-first@example.com' },
    );
    expect(booked.status).toBe(201);

    const bufferBlocked = await guestBook(
      ctx,
      targetFor(resourceSetup, r1000, { staffId: resourceSetup.staff2!.id }),
      { email: 'resbuf-second@example.com' },
    );
    expect(bufferBlocked.status).toBe(409);
    expect(bufferBlocked.body.error.details).toMatchObject({ reason: 'RESOURCE_CONFLICT' });

    const afterBuffer = await guestBook(
      ctx,
      targetFor(resourceSetup, r1015, { staffId: resourceSetup.staff2!.id }),
      { email: 'resbuf-third@example.com' },
    );
    expect(afterBuffer.status).toBe(201);

    // Stale availability: check 09:00 is offered, book it, then recheck and retry.
    const setup = await setupBooking(ctx, 'recalculate@example.com');
    const t0900 = localSlot(setup.date, '09:00');
    const t1000 = localSlot(setup.date, '10:00');
    const t1100 = localSlot(setup.date, '11:00');

    const before = await fetchDayAvailability(setup);
    expect(before.appointmentConflictCheck.implemented).toBe(true);
    expect(before.days[0]!.slots.map((slot) => slot.start)).toContain(t0900);
    expect(before.days[0]!.slots.map((slot) => slot.start)).toContain(t1000);

    const first = await guestBook(ctx, targetFor(setup, t0900), { email: 'recalc-first@example.com' });
    expect(first.status).toBe(201);

    const after = await fetchDayAvailability(setup);
    const afterStarts = after.days[0]!.slots.map((slot) => slot.start);
    expect(afterStarts).not.toContain(t0900);
    expect(afterStarts).toContain(t1000);

    const staleRetry = await guestBook(ctx, targetFor(setup, t0900), {
      email: 'recalc-second@example.com',
    });
    expect(staleRetry.status).toBe(409);
    expect(staleRetry.body.error.code).toBe('SLOT_UNAVAILABLE');

    // Schedule changed after an availability read: booking recalculates and rejects.
    expect(afterStarts).toContain(t1100);
    expectStatus(
      await setup.api.post(`${setup.pathBase}/staff/${setup.staff.id}/breaks`).send({
        branchId: setup.branch.id,
        dayOfWeek: isoDayOfWeek(setup.date),
        startTime: '11:00',
        endTime: '12:00',
        name: 'Late break',
      }),
      201,
      'add break',
    );
    const postBreak = await fetchDayAvailability(setup);
    expect(postBreak.days[0]!.slots.map((slot) => slot.start)).not.toContain(t1100);
    const rejectedByBreak = await guestBook(ctx, targetFor(setup, t1100), {
      email: 'recalc-third@example.com',
    });
    expect(rejectedByBreak.status).toBe(409);
    expect(rejectedByBreak.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(rejectedByBreak.body.error.details).toMatchObject({ reason: 'NOT_AVAILABLE' });
  });

  // -------------------------------------------------------------------------
  // Rescheduling
  // -------------------------------------------------------------------------

  it('reschedules while excluding the appointment itself and leaves the original unchanged on failure', async () => {
    const setup = await setupBooking(ctx, 'reschedule@example.com', { resourceCount: 1 });
    const t0900 = localSlot(setup.date, '09:00');
    const t0930 = localSlot(setup.date, '09:30');
    const t1100 = localSlot(setup.date, '11:00');
    const t1200 = localSlot(setup.date, '12:00');

    const customer = await createUserSession(ctx, 'reschedule-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);
    const created = await authBook(ctx, customer.accessToken, targetFor(setup, t0900));
    expect(created.status).toBe(201);
    const appointment = created.body.appointment;

    // Move within the appointment's own old interval: self is excluded from conflicts.
    const moved = await customerApi
      .post(`/api/v1/appointments/me/${appointment.id}/reschedule`)
      .send({ startsAt: t0930 });
    expect(moved.status).toBe(200);
    expect(moved.body.appointment).toMatchObject({
      startsAt: t0930,
      endsAt: localSlot(setup.date, '10:30'),
      occupiedStartsAt: t0930,
      occupiedEndsAt: localSlot(setup.date, '10:30'),
      status: 'CONFIRMED',
    });
    expect(moved.body.appointment.resources).toHaveLength(1);
    expect(moved.body.appointment.resources[0]).toMatchObject({
      resourceId: setup.resources[0]!.id,
      occupiedStartsAt: t0930,
      releasedAt: null,
    });

    const history = await ctx.prisma.appointmentHistory.findMany({
      where: { appointmentId: appointment.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(history.map((entry) => entry.event)).toEqual(['CREATED', 'RESCHEDULED']);
    expect(history[1]!.metadata).toMatchObject({
      previous: { startsAt: t0900 },
      next: { startsAt: t0930 },
    });
    const outbox = await ctx.prisma.notificationOutbox.findMany({
      where: { appointmentId: appointment.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(outbox.map((row) => row.eventType)).toEqual([
      'APPOINTMENT_CONFIRMED',
      'APPOINTMENT_REMINDER',
      'APPOINTMENT_RESCHEDULED',
      'APPOINTMENT_REMINDER',
    ]);
    expect(outbox.filter((row) => row.eventType !== 'APPOINTMENT_REMINDER').every((row) => row.status === 'SENT')).toBe(true);
    expect(
      ctx.emails.some(
        (message) =>
          message.to === 'reschedule-customer@example.com' &&
          message.subject === `Appointment rescheduled: ${appointment.bookingReference}`,
      ),
    ).toBe(true);

    // Second appointment blocks 11:00.
    const blocker = await guestBook(ctx, targetFor(setup, t1100), {
      email: 'reschedule-blocker@example.com',
    });
    expect(blocker.status).toBe(201);

    const auditsBeforeFailure = await ctx.prisma.auditLog.count({
      where: { action: 'appointment.rescheduled', entityId: appointment.id },
    });
    const outboxBeforeFailure = await ctx.prisma.notificationOutbox.count();

    const failed = await customerApi
      .post(`/api/v1/appointments/me/${appointment.id}/reschedule`)
      .send({ startsAt: t1100 });
    expect(failed.status).toBe(409);
    expect(failed.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(failed.body.error.details).toMatchObject({ reason: 'STAFF_CONFLICT' });

    const unchanged = await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
    expect(unchanged.startsAt.toISOString()).toBe(t0930);
    expect(unchanged.endsAt.toISOString()).toBe(localSlot(setup.date, '10:30'));
    expect(unchanged.staffId).toBe(setup.staff.id);
    expect(unchanged.status).toBe('CONFIRMED');
    expect(
      await ctx.prisma.appointmentHistory.count({ where: { appointmentId: appointment.id } }),
    ).toBe(2);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'appointment.rescheduled', entityId: appointment.id } })).toBe(
      auditsBeforeFailure,
    );
    expect(await ctx.prisma.notificationOutbox.count()).toBe(outboxBeforeFailure);

    const outsideHours = await customerApi
      .post(`/api/v1/appointments/me/${appointment.id}/reschedule`)
      .send({ startsAt: localSlot(setup.date, '08:00') });
    expect(outsideHours.status).toBe(409);
    expect(outsideHours.body.error.code).toBe('SLOT_UNAVAILABLE');

    const pastReschedule = await customerApi
      .post(`/api/v1/appointments/me/${appointment.id}/reschedule`)
      .send({ startsAt: new Date(Date.now() - 60_000).toISOString() });
    expect(pastReschedule.status).toBe(422);
    expect(pastReschedule.body.error.code).toBe('APPOINTMENT_IN_PAST');

    // Other actors are rejected.
    const otherCustomer = await createUserSession(ctx, 'reschedule-other-customer@example.com');
    const foreignCustomerReschedule = await apiFor(ctx, otherCustomer.accessToken)
      .post(`/api/v1/appointments/me/${appointment.id}/reschedule`)
      .send({ startsAt: t1200 });
    expect(foreignCustomerReschedule.status).toBe(404);

    const otherTenant = await createTenant(ctx, 'reschedule-other-tenant@example.com');
    const otherOwnerApi = apiFor(ctx, otherTenant.session.accessToken);
    const foreignBusinessReschedule = await otherOwnerApi
      .post(`/api/v1/businesses/${setup.tenant.business.id}/appointments/${appointment.id}/reschedule`)
      .send({ startsAt: t1200 });
    expect(foreignBusinessReschedule.status).toBe(404);

    // Business member reschedule bypasses the customer cutoff and records the actor.
    const ownerReschedule = await setup.api
      .post(`/api/v1/businesses/${setup.tenant.business.id}/appointments/${appointment.id}/reschedule`)
      .send({ startsAt: t1200 });
    expect(ownerReschedule.status).toBe(200);
    expect(ownerReschedule.body.appointment.startsAt).toBe(t1200);
    const latestHistory = await ctx.prisma.appointmentHistory.findFirstOrThrow({
      where: { appointmentId: appointment.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(latestHistory).toMatchObject({
      event: 'RESCHEDULED',
      actorType: 'BUSINESS_MEMBER',
      actorUserId: setup.tenant.session.userId,
    });
  });

  it('reschedules to a new service and staff member and updates snapshots', async () => {
    const setup = await setupBooking(ctx, 'reschedule-service@example.com', { extraStaff: true });
    const customer = await createUserSession(ctx, 'reschedule-service-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);

    const service2 = expectStatus(
      await setup.api.post(`${setup.pathBase}/services`).send({
        name: 'Premium Session',
        durationMinutes: 90,
        priceAmount: 50000,
        currency: 'ETB',
      }),
      201,
      'create service 2',
    ).body.service;
    expectStatus(
      await setup.api
        .post(`${setup.pathBase}/services/${service2.id}/branches`)
        .send({ branchId: setup.branch.id }),
      201,
      'assign service 2',
    );
    expectStatus(
      await setup.api
        .post(`${setup.pathBase}/staff/${setup.staff2!.id}/services`)
        .send({ serviceId: service2.id }),
      201,
      'qualify staff 2 for service 2',
    );

    const t0900 = localSlot(setup.date, '09:00');
    const t1100 = localSlot(setup.date, '11:00');
    const booked = await authBook(
      ctx,
      customer.accessToken,
      targetFor(setup, t0900, { staffId: setup.staff.id }),
    );
    expect(booked.status).toBe(201);
    const appointmentId = booked.body.appointment.id as string;

    const rescheduled = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/reschedule`)
      .send({ startsAt: t1100, serviceId: service2.id, staffId: setup.staff2!.id });
    expect(rescheduled.status).toBe(200);
    expect(rescheduled.body.appointment).toMatchObject({
      startsAt: t1100,
      endsAt: localSlot(setup.date, '12:30'),
      serviceId: service2.id,
      staffId: setup.staff2!.id,
      service: {
        id: service2.id,
        name: 'Premium Session',
        durationMinutes: 90,
        priceAmount: 50000,
        currency: 'ETB',
      },
      staff: { id: setup.staff2!.id, name: 'Staff Two' },
      branch: { id: setup.branch.id, name: 'Main Branch' },
    });
    expect(rescheduled.body.appointment.bookingReference).toBe(booked.body.appointment.bookingReference);

    const history = await ctx.prisma.appointmentHistory.findMany({
      where: { appointmentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(history.map((entry) => entry.event)).toEqual(['CREATED', 'RESCHEDULED']);
    expect(history[1]!.metadata).toMatchObject({
      previous: {
        serviceId: setup.service.id,
        serviceName: 'Consultation',
        staffId: setup.staff.id,
        staffName: 'Staff One',
        startsAt: t0900,
      },
      next: {
        serviceId: service2.id,
        staffId: setup.staff2!.id,
        startsAt: t1100,
      },
    });
    const outbox = await ctx.prisma.notificationOutbox.findMany({
      where: { appointmentId, eventType: 'APPOINTMENT_RESCHEDULED' },
    });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.status).toBe('SENT');
  });

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  it('cancels within policy, releases resources, and records history, audit, and notification', async () => {
    const setup = await setupBooking(ctx, 'cancel@example.com', { resourceCount: 1 });
    const customer = await createUserSession(ctx, 'cancel-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);
    const startsAt = localSlot(setup.date, '09:00');

    const booked = await authBook(ctx, customer.accessToken, targetFor(setup, startsAt));
    expect(booked.status).toBe(201);
    const appointmentId = booked.body.appointment.id as string;
    const reference = booked.body.appointment.bookingReference as string;
    expect(booked.body.appointment.resources[0].resourceId).toBe(setup.resources[0]!.id);

    const cancelled = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/cancel`)
      .send({ reason: 'Plans changed' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.appointment).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: 'Plans changed',
    });
    expect(cancelled.body.appointment.cancelledAt).not.toBeNull();
    expect(cancelled.body.appointment.resources[0].releasedAt).not.toBeNull();

    const allocation = await ctx.prisma.appointmentResource.findFirstOrThrow({
      where: { appointmentId },
    });
    expect(allocation.releasedAt).not.toBeNull();

    const history = await ctx.prisma.appointmentHistory.findMany({
      where: { appointmentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(history.map((entry) => entry.event)).toEqual(['CREATED', 'STATUS_CHANGED']);
    expect(history[1]).toMatchObject({
      fromStatus: 'CONFIRMED',
      toStatus: 'CANCELLED',
      actorType: 'CUSTOMER',
      actorUserId: customer.userId,
      metadata: { reason: 'Plans changed' },
    });

    const audits = await ctx.prisma.auditLog.findMany({
      where: { businessId: setup.tenant.business.id, action: 'appointment.cancelled' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: appointmentId, actorUserId: customer.userId });

    const outbox = await ctx.prisma.notificationOutbox.findMany({
      where: { appointmentId, eventType: 'APPOINTMENT_CANCELLED' },
    });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.status).toBe('SENT');
    expect(
      ctx.emails.some(
        (message) =>
          message.to === 'cancel-customer@example.com' &&
          message.subject === `Appointment cancelled: ${reference}`,
      ),
    ).toBe(true);

    // The slot and exclusive resource are free again.
    const rebooked = await guestBook(ctx, targetFor(setup, startsAt), {
      email: 'cancel-rebook@example.com',
    });
    expect(rebooked.status).toBe(201);

    const secondCancel = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/cancel`)
      .send({});
    expect(secondCancel.status).toBe(409);
    expect(secondCancel.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('enforces customer cancellation and reschedule cutoffs while business members bypass them', async () => {
    const setup = await setupBooking(ctx, 'cutoff@example.com', {
      business: { cancelCutoffMinutes: 10080, rescheduleCutoffMinutes: 10080 },
    });
    const customer = await createUserSession(ctx, 'cutoff-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);
    const startsAt = localSlot(setup.date, '09:00');
    const newStartsAt = localSlot(setup.date, '10:00');

    const booked = await authBook(ctx, customer.accessToken, targetFor(setup, startsAt));
    expect(booked.status).toBe(201);
    const appointmentId = booked.body.appointment.id as string;

    const cancelBlocked = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/cancel`)
      .send({});
    expect(cancelBlocked.status).toBe(422);
    expect(cancelBlocked.body.error.code).toBe('CANCELLATION_NOT_ALLOWED');

    const rescheduleBlocked = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/reschedule`)
      .send({ startsAt: newStartsAt });
    expect(rescheduleBlocked.status).toBe(422);
    expect(rescheduleBlocked.body.error.code).toBe('RESCHEDULE_NOT_ALLOWED');

    const unchanged = await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    expect(unchanged.status).toBe('CONFIRMED');
    expect(unchanged.startsAt.toISOString()).toBe(startsAt);

    const ownerReschedule = await setup.api
      .post(`/api/v1/businesses/${setup.tenant.business.id}/appointments/${appointmentId}/reschedule`)
      .send({ startsAt: newStartsAt });
    expect(ownerReschedule.status).toBe(200);
    expect(ownerReschedule.body.appointment.startsAt).toBe(newStartsAt);

    const ownerCancel = await setup.api
      .post(`/api/v1/businesses/${setup.tenant.business.id}/appointments/${appointmentId}/cancel`)
      .send({ reason: 'Business closed' });
    expect(ownerCancel.status).toBe(200);
    expect(ownerCancel.body.appointment.status).toBe('CANCELLED');
    expect(ownerCancel.body.appointment.cancellationReason).toBe('Business closed');

    const cancelledOutbox = await ctx.prisma.notificationOutbox.findMany({
      where: { appointmentId, eventType: 'APPOINTMENT_CANCELLED' },
    });
    expect(cancelledOutbox).toHaveLength(1);
    expect(cancelledOutbox[0]!.status).toBe('SENT');
  });

  it('enforces completion and no-show authorization, rejects invalid transitions, and blocks cross-tenant changes', async () => {
    const setup = await setupBooking(ctx, 'lifecycle@example.com', { extraStaff: true });
    const customer = await createUserSession(ctx, 'lifecycle-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);

    const staffUser = await createUserSession(ctx, 'lifecycle-staff-one@example.com');
    const staff2User = await createUserSession(ctx, 'lifecycle-staff-two@example.com');
    expectStatus(
      await setup.api
        .patch(`${setup.pathBase}/staff/${setup.staff.id}`)
        .send({ userId: staffUser.userId }),
      200,
      'link staff one',
    );
    expectStatus(
      await setup.api
        .patch(`${setup.pathBase}/staff/${setup.staff2!.id}`)
        .send({ userId: staff2User.userId }),
      200,
      'link staff two',
    );

    const book = async (time: string, staffId: string) => {
      const response = await authBook(
        ctx,
        customer.accessToken,
        targetFor(setup, localSlot(setup.date, time), { staffId }),
      );
      expect(response.status).toBe(201);
      return response.body.appointment as { id: string };
    };

    const a1 = await book('09:00', setup.staff.id);
    const a2 = await book('10:00', setup.staff.id);
    const a3 = await book('09:00', setup.staff2!.id);
    const a4 = await book('11:00', setup.staff2!.id);
    const a5 = await book('12:00', setup.staff2!.id);
    const businessPath = `/api/v1/businesses/${setup.tenant.business.id}/appointments`;
    const staffApi = apiFor(ctx, staffUser.accessToken);
    const staff2Api = apiFor(ctx, staff2User.accessToken);

    // Assigned staff completes own appointment.
    const completed = await staffApi.patch(`${businessPath}/${a1.id}/status`).send({ status: 'COMPLETED' });
    expect(completed.status).toBe(200);
    expect(completed.body.appointment.status).toBe('COMPLETED');
    expect(completed.body.appointment.completedAt).not.toBeNull();

    let history = await ctx.prisma.appointmentHistory.findFirstOrThrow({
      where: { appointmentId: a1.id, event: 'STATUS_CHANGED' },
    });
    expect(history).toMatchObject({
      fromStatus: 'CONFIRMED',
      toStatus: 'COMPLETED',
      actorType: 'STAFF',
      actorStaffId: setup.staff.id,
      actorUserId: staffUser.userId,
    });
    expect(
      await ctx.prisma.auditLog.count({
        where: { businessId: setup.tenant.business.id, action: 'appointment.completed', entityId: a1.id },
      }),
    ).toBe(1);

    // Invalid transitions from a terminal status.
    const completeAgain = await staffApi
      .patch(`${businessPath}/${a1.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(completeAgain.status).toBe(409);
    expect(completeAgain.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const noShowAfterComplete = await staffApi
      .patch(`${businessPath}/${a1.id}/status`)
      .send({ status: 'NO_SHOW' });
    expect(noShowAfterComplete.status).toBe(409);
    expect(noShowAfterComplete.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const cancelAsStaff = await staffApi
      .patch(`${businessPath}/${a1.id}/status`)
      .send({ status: 'CANCELLED' });
    expect(cancelAsStaff.status).toBe(403);
    expect(cancelAsStaff.body.error.code).toBe('FORBIDDEN');

    // Customer cannot cancel a completed appointment.
    const cancelCompleted = await customerApi
      .post(`/api/v1/appointments/me/${a1.id}/cancel`)
      .send({});
    expect(cancelCompleted.status).toBe(409);
    expect(cancelCompleted.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Assigned staff marks own appointment as no-show.
    const noShow = await staffApi
      .patch(`${businessPath}/${a2.id}/status`)
      .send({ status: 'NO_SHOW' });
    expect(noShow.status).toBe(200);
    expect(noShow.body.appointment.status).toBe('NO_SHOW');
    expect(noShow.body.appointment.noShowAt).not.toBeNull();
    expect(
      await ctx.prisma.auditLog.count({
        where: { businessId: setup.tenant.business.id, action: 'appointment.no_show', entityId: a2.id },
      }),
    ).toBe(1);

    // A staff member cannot manage another staff member's appointment.
    const otherStaffAppointment = await staffApi
      .patch(`${businessPath}/${a3.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(otherStaffAppointment.status).toBe(403);
    expect(otherStaffAppointment.body.error.code).toBe('FORBIDDEN');

    const otherStaffCancel = await staff2Api
      .patch(`${businessPath}/${a3.id}/status`)
      .send({ status: 'CANCELLED' });
    expect(otherStaffCancel.status).toBe(403);

    // Assigned staff two can complete own appointment.
    const completedByStaff2 = await staff2Api
      .patch(`${businessPath}/${a3.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(completedByStaff2.status).toBe(200);
    expect(completedByStaff2.body.appointment.status).toBe('COMPLETED');

    // No-show is also a terminal status.
    const noShowAgain = await staffApi
      .patch(`${businessPath}/${a2.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(noShowAgain.status).toBe(409);
    expect(noShowAgain.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // OWNER can complete or mark no-show within the business.
    const ownerCompleted = await setup.api
      .patch(`${businessPath}/${a4.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(ownerCompleted.status).toBe(200);
    expect(ownerCompleted.body.appointment.status).toBe('COMPLETED');

    // RECEPTIONIST cannot use the status endpoint.
    const receptionist = await createUserSession(ctx, 'lifecycle-receptionist@example.com');
    await ctx.prisma.businessMember.create({
      data: {
        businessId: setup.tenant.business.id,
        userId: receptionist.userId,
        role: 'RECEPTIONIST',
      },
    });
    const receptionistStatus = await apiFor(ctx, receptionist.accessToken)
      .patch(`${businessPath}/${a5.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(receptionistStatus.status).toBe(403);
    expect(receptionistStatus.body.error.code).toBe('FORBIDDEN');

    // MANAGER can cancel within the business.
    const manager = await createUserSession(ctx, 'lifecycle-manager@example.com');
    await ctx.prisma.businessMember.create({
      data: { businessId: setup.tenant.business.id, userId: manager.userId, role: 'MANAGER' },
    });
    const managerCancel = await apiFor(ctx, manager.accessToken)
      .patch(`${businessPath}/${a5.id}/status`)
      .send({ status: 'CANCELLED', reason: 'Overbooked' });
    expect(managerCancel.status).toBe(200);
    expect(managerCancel.body.appointment).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: 'Overbooked',
    });

    // Cross-tenant modifications are rejected.
    const otherTenant = await createTenant(ctx, 'lifecycle-other-business@example.com');
    const otherOwnerApi = apiFor(ctx, otherTenant.session.accessToken);
    const otherOwnerOnThisBusiness = await otherOwnerApi
      .patch(`${businessPath}/${a3.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(otherOwnerOnThisBusiness.status).toBe(404);
    expect(otherOwnerOnThisBusiness.body.error.code).toBe('BUSINESS_NOT_FOUND');

    const thisAppointmentInOtherBusiness = await otherOwnerApi
      .patch(`/api/v1/businesses/${otherTenant.business.id}/appointments/${a3.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(thisAppointmentInOtherBusiness.status).toBe(404);
    expect(thisAppointmentInOtherBusiness.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    const foreignCancel = await otherOwnerApi
      .post(`${businessPath}/${a2.id}/cancel`)
      .send({});
    expect(foreignCancel.status).toBe(404);

    const foreignReschedule = await otherOwnerApi
      .post(`${businessPath}/${a2.id}/reschedule`)
      .send({ startsAt: localSlot(setup.date, '14:00') });
    expect(foreignReschedule.status).toBe(404);

    const unknownAppointment = await setup.api
      .patch(`${businessPath}/${randomUUID()}/status`)
      .send({ status: 'COMPLETED' });
    expect(unknownAppointment.status).toBe(404);
    expect(unknownAppointment.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    history = await ctx.prisma.appointmentHistory.findFirstOrThrow({
      where: { appointmentId: a5.id, event: 'STATUS_CHANGED' },
    });
    expect(history.actorType).toBe('BUSINESS_MEMBER');
    expect(history.actorUserId).toBe(manager.userId);
  });

  // -------------------------------------------------------------------------
  // History, isolation, lists, security, notifications
  // -------------------------------------------------------------------------

  it('preserves appointment history across reschedule and cancel and restricts history access', async () => {
    const setup = await setupBooking(ctx, 'history@example.com');
    const customer = await createUserSession(ctx, 'history-customer@example.com');
    const otherCustomer = await createUserSession(ctx, 'history-other-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);

    const t0900 = localSlot(setup.date, '09:00');
    const t1000 = localSlot(setup.date, '10:00');
    const booked = await authBook(ctx, customer.accessToken, targetFor(setup, t0900));
    expect(booked.status).toBe(201);
    const appointmentId = booked.body.appointment.id as string;

    const rescheduled = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/reschedule`)
      .send({ startsAt: t1000 });
    expect(rescheduled.status).toBe(200);

    const cancelled = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/cancel`)
      .send({ reason: 'No longer needed' });
    expect(cancelled.status).toBe(200);

    const customerHistory = await customerApi.get(
      `/api/v1/appointments/me/${appointmentId}/history`,
    );
    expect(customerHistory.status).toBe(200);
    const entries = customerHistory.body.history as Array<{
      event: string;
      fromStatus: string | null;
      toStatus: string;
      actorType: string;
      actorUserId: string | null;
      metadata: Record<string, unknown> | null;
      createdAt: string;
    }>;
    expect(entries.map((entry) => entry.event)).toEqual([
      'CREATED',
      'RESCHEDULED',
      'STATUS_CHANGED',
    ]);
    expect(entries[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'CONFIRMED',
      actorType: 'CUSTOMER',
      actorUserId: customer.userId,
    });
    expect(entries[1]).toMatchObject({
      fromStatus: 'CONFIRMED',
      toStatus: 'CONFIRMED',
      actorType: 'CUSTOMER',
    });
    expect(entries[1]!.metadata).toMatchObject({ previous: { startsAt: t0900 } });
    expect(entries[2]).toMatchObject({
      fromStatus: 'CONFIRMED',
      toStatus: 'CANCELLED',
      actorType: 'CUSTOMER',
    });
    expect(entries[2]!.metadata).toMatchObject({ reason: 'No longer needed' });

    const businessHistory = await setup.api.get(
      `/api/v1/businesses/${setup.tenant.business.id}/appointments/${appointmentId}/history`,
    );
    expect(businessHistory.status).toBe(200);
    expect(businessHistory.body.history).toHaveLength(3);

    const otherHistory = await apiFor(ctx, otherCustomer.accessToken).get(
      `/api/v1/appointments/me/${appointmentId}/history`,
    );
    expect(otherHistory.status).toBe(404);
    expect(otherHistory.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    const unauthenticated = await request(server(ctx)).get(
      `/api/v1/appointments/me/${appointmentId}/history`,
    );
    expect(unauthenticated.status).toBe(401);

    const rescheduleCancelled = await customerApi
      .post(`/api/v1/appointments/me/${appointmentId}/reschedule`)
      .send({ startsAt: localSlot(setup.date, '11:00') });
    expect(rescheduleCancelled.status).toBe(409);
    expect(rescheduleCancelled.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('isolates customers and businesses and supports business list filters and pagination', async () => {
    const setupA = await setupBooking(ctx, 'list-a@example.com', { extraStaff: true });
    const setupB = await setupBooking(ctx, 'list-b@example.com');
    const customerA = await createUserSession(ctx, 'list-customer-a@example.com');
    const customerB = await createUserSession(ctx, 'list-customer-b@example.com');
    const apiA = apiFor(ctx, customerA.accessToken);
    const apiB = apiFor(ctx, customerB.accessToken);

    const t0900 = localSlot(setupA.date, '09:00');
    const t1000 = localSlot(setupA.date, '10:00');

    const a1 = expectStatus(
      await authBook(ctx, customerA.accessToken, targetFor(setupA, t0900, { staffId: setupA.staff.id })),
      201,
      'book a1',
    ).body.appointment;
    const a2 = expectStatus(
      await authBook(ctx, customerA.accessToken, targetFor(setupA, t1000, { staffId: setupA.staff.id })),
      201,
      'book a2',
    ).body.appointment;
    const thirdBooking = expectStatus(
      await guestBook(ctx, targetFor(setupA, t0900, { staffId: setupA.staff2!.id }), {
        email: 'list-guest@example.com',
      }),
      201,
      'book third customer',
    );
    const a3 = thirdBooking.body.appointment;

    // Customer B cannot read or change customer A's appointments.
    const bMeBefore = await apiB.get('/api/v1/appointments/me');
    expect(bMeBefore.status).toBe(200);
    expect(bMeBefore.body.appointments).toEqual([]);

    for (const response of [
      await apiB.get(`/api/v1/appointments/me/${a1.id}`),
      await apiB.post(`/api/v1/appointments/me/${a1.id}/cancel`).send({}),
      await apiB.post(`/api/v1/appointments/me/${a1.id}/reschedule`).send({ startsAt: t1000 }),
      await apiB.get(`/api/v1/appointments/me/${a1.id}/history`),
      await apiB.get(`/api/v1/appointments/reference/${a1.bookingReference}`),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('APPOINTMENT_NOT_FOUND');
    }

    const referenceOwn = await apiA.get(
      `/api/v1/appointments/reference/${a1.bookingReference}`,
    );
    expect(referenceOwn.status).toBe(200);
    expect(referenceOwn.body.appointment.id).toBe(a1.id);

    const referenceNoAuth = await request(server(ctx)).get(
      `/api/v1/appointments/reference/${a1.bookingReference}`,
    );
    expect(referenceNoAuth.status).toBe(401);

    // Customer B's own booking appears only in their own list.
    const bBooking = expectStatus(
      await authBook(ctx, customerB.accessToken, targetFor(setupB, localSlot(setupB.date, '09:00'))),
      201,
      'book b',
    ).body.appointment;
    const bMe = await apiB.get('/api/v1/appointments/me');
    expect(bMe.body.appointments.map((item: { id: string }) => item.id)).toEqual([bBooking.id]);

    // Business A list: pagination, filters, ordering.
    const businessPath = `/api/v1/businesses/${setupA.tenant.business.id}/appointments`;
    const all = await setupA.api.get(businessPath);
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ page: 1, limit: 20, total: 3, totalPages: 1 });
    expect(all.body.appointments.map((item: { id: string }) => item.id)).toEqual([
      ...[a1.id, a3.id].sort(),
      a2.id,
    ]);
    expect(JSON.stringify(all.body)).not.toContain('managementToken');
    expect(JSON.stringify(all.body)).not.toContain('managementTokenHash');

    const pageOne = await setupA.api.get(`${businessPath}?page=1&limit=2`);
    expect(pageOne.status).toBe(200);
    expect(pageOne.body).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(pageOne.body.appointments).toHaveLength(2);
    const pageTwo = await setupA.api.get(`${businessPath}?page=2&limit=2`);
    expect(pageTwo.status).toBe(200);
    expect(pageTwo.body.appointments).toHaveLength(1);
    expect(pageTwo.body.appointments[0].id).toBe(a2.id);

    const byStaffOne = await setupA.api.get(`${businessPath}?staffId=${setupA.staff.id}`);
    expect(byStaffOne.body.appointments.map((item: { id: string }) => item.id)).toEqual([
      a1.id,
      a2.id,
    ]);
    const byStaffTwo = await setupA.api.get(`${businessPath}?staffId=${setupA.staff2!.id}`);
    expect(byStaffTwo.body.appointments.map((item: { id: string }) => item.id)).toEqual([a3.id]);
    const byBranch = await setupA.api.get(`${businessPath}?branchId=${setupA.branch.id}`);
    expect(byBranch.body.total).toBe(3);
    const byRandomBranch = await setupA.api.get(`${businessPath}?branchId=${randomUUID()}`);
    expect(byRandomBranch.body.total).toBe(0);
    const byService = await setupA.api.get(`${businessPath}?serviceId=${setupA.service.id}`);
    expect(byService.body.total).toBe(3);
    const byStatus = await setupA.api.get(`${businessPath}?status=CONFIRMED`);
    expect(byStatus.body.total).toBe(3);
    const byCancelled = await setupA.api.get(`${businessPath}?status=CANCELLED`);
    expect(byCancelled.body.total).toBe(0);
    const byRange = await setupA.api.get(
      `${businessPath}?from=${encodeURIComponent(t1000)}&to=${encodeURIComponent(t1000)}`,
    );
    expect(byRange.body.appointments.map((item: { id: string }) => item.id)).toEqual([a2.id]);
    const byWideRange = await setupA.api.get(
      `${businessPath}?from=${encodeURIComponent(t0900)}&to=${encodeURIComponent(t1000)}`,
    );
    expect(byWideRange.body.total).toBe(3);

    for (const query of [
      'page=0',
      'limit=101',
      'status=UNKNOWN',
      `from=${encodeURIComponent(t1000)}&to=${encodeURIComponent(t0900)}`,
      'from=not-a-date',
    ]) {
      const invalid = await setupA.api.get(`${businessPath}?${query}`);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Business B cannot access business A's appointments.
    const otherList = await setupB.api.get(businessPath);
    expect(otherList.status).toBe(404);
    expect(otherList.body.error.code).toBe('BUSINESS_NOT_FOUND');
    const otherGet = await setupB.api.get(`${businessPath}/${a1.id}`);
    expect(otherGet.status).toBe(404);
    const otherOwnPath = await setupB.api.get(
      `/api/v1/businesses/${setupB.tenant.business.id}/appointments/${a1.id}`,
    );
    expect(otherOwnPath.status).toBe(404);
    expect(otherOwnPath.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    // Outsider and unauthenticated access.
    const outsider = await createUserSession(ctx, 'list-outsider@example.com');
    expect((await apiFor(ctx, outsider.accessToken).get(businessPath)).status).toBe(404);
    expect((await request(server(ctx)).get(businessPath)).status).toBe(401);
    expect((await request(server(ctx)).get('/api/v1/appointments/me')).status).toBe(401);
  });

  it('creates outbox rows transactionally and retries after email provider failure', async () => {
    const setup = await setupBooking(ctx, 'outbox@example.com', { extraStaff: true });
    const t0900 = localSlot(setup.date, '09:00');
    const t1000 = localSlot(setup.date, '10:00');

    const customer = await createUserSession(ctx, 'provider-failure@example.com');
    ctx.emailControl.fail = true;
    ctx.emailControl.failReason = 'Simulated provider outage.';
    const booked = await authBook(ctx, customer.accessToken, targetFor(setup, t0900));
    expect(booked.status).toBe(201);
    const appointmentId = booked.body.appointment.id as string;

    // Booking is committed even though delivery failed.
    const appointmentRow = await ctx.prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
    });
    expect(appointmentRow.status).toBe('CONFIRMED');
    expect(await ctx.prisma.appointmentHistory.count({ where: { appointmentId } })).toBe(1);
    expect(
      await ctx.prisma.auditLog.count({
        where: { businessId: setup.tenant.business.id, action: 'appointment.created', entityId: appointmentId },
      }),
    ).toBe(1);

    let outboxRow = await ctx.prisma.notificationOutbox.findFirstOrThrow({
      where: { appointmentId, eventType: 'APPOINTMENT_CONFIRMED' },
    });
    expect(outboxRow).toMatchObject({
      eventType: 'APPOINTMENT_CONFIRMED',
      status: 'FAILED',
      attempts: 1,
      recipientEmail: 'provider-failure@example.com',
    });
    expect(outboxRow.lastError).toContain('Simulated provider outage.');
    expect(
      ctx.emails.filter(
        (message) =>
          message.to === 'provider-failure@example.com' &&
          message.subject.includes(booked.body.appointment.bookingReference),
      ),
    ).toHaveLength(0);

    // Provider recovers: the outbox row is retried and sent exactly once.
    ctx.emailControl.fail = false;
    const outboxService = ctx.app.get(NotificationOutboxService);
    const dispatch = await outboxService.dispatchPending();
    expect(dispatch.failed).toBe(0);
    expect(dispatch.sent).toBeGreaterThanOrEqual(1);
    outboxRow = await ctx.prisma.notificationOutbox.findFirstOrThrow({
      where: { appointmentId, eventType: 'APPOINTMENT_CONFIRMED' },
    });
    expect(outboxRow).toMatchObject({ status: 'SENT', attempts: 2, lastError: null });
    expect(outboxRow.sentAt).not.toBeNull();
    expect(
      ctx.emails.filter(
        (message) =>
          message.to === 'provider-failure@example.com' &&
          message.subject.includes(booked.body.appointment.bookingReference),
      ),
    ).toHaveLength(1);

    // A failed booking writes nothing: no appointment, history, audit, or outbox.
    const appointmentsBefore = await ctx.prisma.appointment.count();
    const outboxBefore = await ctx.prisma.notificationOutbox.count();
    const auditBefore = await ctx.prisma.auditLog.count({ where: { action: 'appointment.created' } });
    const historyBefore = await ctx.prisma.appointmentHistory.count();

    const conflict = await guestBook(
      ctx,
      targetFor(setup, t0900, { staffId: setup.staff.id }),
      { email: 'provider-conflict@example.com' },
    );
    expect(conflict.status).toBe(409);
    expect(await ctx.prisma.appointment.count()).toBe(appointmentsBefore);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(outboxBefore);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'appointment.created' } })).toBe(
      auditBefore,
    );
    expect(await ctx.prisma.appointmentHistory.count()).toBe(historyBefore);

    // A failed reschedule leaves the original appointment and outbox untouched.
    const blocker = await guestBook(
      ctx,
      targetFor(setup, t1000, { staffId: setup.staff2!.id }),
      { email: 'reschedule-outbox-blocker@example.com' },
    );
    expect(blocker.status).toBe(201);
    const outboxCountBefore = await ctx.prisma.notificationOutbox.count();
    const failedReschedule = await apiFor(ctx, customer.accessToken)
      .post(`/api/v1/appointments/me/${appointmentId}/reschedule`)
      .send({ startsAt: t1000, staffId: setup.staff2!.id });
    expect(failedReschedule.status).toBe(409);
    expect(failedReschedule.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(await ctx.prisma.notificationOutbox.count()).toBe(outboxCountBefore);
    const original = await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    expect(original.startsAt.toISOString()).toBe(t0900);
  });

  it('handles idempotent replays without duplicate bookings, outbox rows, or confirmation emails', async () => {
    const setup = await setupBooking(ctx, 'idempotency@example.com');
    const customer = await createUserSession(ctx, 'idempotency-customer@example.com');
    const customerApi = apiFor(ctx, customer.accessToken);
    const t0900 = localSlot(setup.date, '09:00');
    const t1000 = localSlot(setup.date, '10:00');

    const key = 'appointment-idem-auth-0001';
    const first = await authBook(ctx, customer.accessToken, targetFor(setup, t0900), {
      'Idempotency-Key': key,
    });
    expect(first.status).toBe(201);
    expect(first.headers['idempotency-replayed']).toBeUndefined();

    const replay = await authBook(ctx, customer.accessToken, targetFor(setup, t0900), {
      'Idempotency-Key': key,
    });
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(replay.body.appointment.id).toBe(first.body.appointment.id);

    await ctx.app.get(NotificationOutboxService).dispatchPending();
    expect(await ctx.prisma.appointment.count()).toBe(1);
    expect(await ctx.prisma.bookingIdempotency.count()).toBe(1);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(2);
    expect(await ctx.prisma.appointmentHistory.count()).toBe(1);
    expect(
      await ctx.prisma.auditLog.count({ where: { action: 'appointment.created' } }),
    ).toBe(1);
    expect(
      ctx.emails.filter(
        (message) =>
          message.to === 'idempotency-customer@example.com' &&
          message.subject.includes(first.body.appointment.bookingReference),
      ),
    ).toHaveLength(1);

    const reused = await authBook(
      ctx,
      customer.accessToken,
      targetFor(setup, t1000),
      { 'Idempotency-Key': key },
    );
    expect(reused.status).toBe(422);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await ctx.prisma.appointment.count()).toBe(1);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(2);

    const invalidKey = await authBook(ctx, customer.accessToken, targetFor(setup, t1000), {
      'Idempotency-Key': 'bad key with spaces',
    });
    expect(invalidKey.status).toBe(400);
    expect(invalidKey.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');

    // A second customer's replay uses their own idempotency scope and returns no token.
    const customerTwo = await createUserSession(ctx, 'idempotency-customer-two@example.com');
    const secondKey = 'appointment-idem-customer2-0001';
    const secondFirst = await authBook(ctx, customerTwo.accessToken, targetFor(setup, t1000), {
      'Idempotency-Key': secondKey,
    });
    expect(secondFirst.status).toBe(201);
    expect(secondFirst.body.managementToken).toBeUndefined();

    const secondReplay = await authBook(ctx, customerTwo.accessToken, targetFor(setup, t1000), {
      'Idempotency-Key': secondKey,
    });
    expect(secondReplay.status).toBe(201);
    expect(secondReplay.headers['idempotency-replayed']).toBe('true');
    expect(secondReplay.body.appointment.id).toBe(secondFirst.body.appointment.id);

    await ctx.app.get(NotificationOutboxService).dispatchPending();
    const secondRows = await ctx.prisma.appointment.findMany({
      where: { customerEmail: 'idempotency-customer-two@example.com' },
    });
    expect(secondRows).toHaveLength(1);
    const secondOutbox = await ctx.prisma.notificationOutbox.findMany({
      where: { appointmentId: secondRows[0]!.id, eventType: 'APPOINTMENT_CONFIRMED' },
    });
    expect(secondOutbox).toHaveLength(1);
    expect(secondOutbox[0]!.status).toBe('SENT');
    const storedIdempotency = await ctx.prisma.bookingIdempotency.findFirstOrThrow({
      where: { key: secondKey },
    });
    expect(JSON.stringify(storedIdempotency.responseBody)).not.toContain('managementToken');
    expect(
      ctx.emails.filter(
        (message) =>
          message.to === 'idempotency-customer-two@example.com' &&
          message.subject.includes(secondFirst.body.appointment.bookingReference),
      ),
    ).toHaveLength(1);

    // The customer's own appointment list is unaffected by the replay.
    const list = await customerApi.get('/api/v1/appointments/me');
    expect(list.body.appointments).toHaveLength(1);
  });

  it('does not write guest tokens to logs', () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(String(chunk));
        callback();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, stream);
    const secret = 'guest-management-secret-token-0123456789';

    expect(REDACT_PATHS).toEqual(
      expect.arrayContaining([
        'req.headers["x-management-token"]',
        'managementToken',
        '*.managementToken',
      ]),
    );

    logger.info(
      {
        req: { headers: { 'x-management-token': secret, authorization: `Bearer ${secret}` } },
        managementToken: secret,
      },
      'guest request',
    );
    logger.info({ nested: { managementToken: secret } }, 'nested token');

    const output = chunks.join('');
    expect(output).not.toContain(secret);
    expect(output).toContain('[REDACTED]');
  });
});
