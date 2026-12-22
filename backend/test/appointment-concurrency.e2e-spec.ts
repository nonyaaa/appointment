import { closeTestApp, createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';
import { NotificationOutboxService } from '../src/notifications/notification-outbox.service.js';
import { createUserSession } from './helpers/http.js';
import { authBook, guestBook, localSlot, setupBooking, targetFor } from './helpers/booking.js';

describe('Appointment booking concurrency (e2e, PostgreSQL)', () => {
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

  it('allows only one of two simultaneous bookings for the same staff member and slot', async () => {
    const setup = await setupBooking(ctx, 'race-same-staff@example.com');
    const startsAt = localSlot(setup.date, '09:00');
    const target = targetFor(setup, startsAt);

    const [first, second] = await Promise.all([
      guestBook(ctx, target, { email: 'racer-one@example.com' }),
      guestBook(ctx, target, { email: 'racer-two@example.com' }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const conflict = first.status === 409 ? first : second;
    expect(conflict.body.error.code).toBe('SLOT_UNAVAILABLE');

    await ctx.app.get(NotificationOutboxService).dispatchPending();

    const appointments = await ctx.prisma.appointment.findMany({
      where: { businessId: setup.tenant.business.id },
    });
    expect(appointments).toHaveLength(1);
    expect(appointments[0]?.status).toBe('CONFIRMED');
    expect(appointments[0]?.staffId).toBe(setup.staff.id);
    expect(await ctx.prisma.appointmentHistory.count()).toBe(1);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(2);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'appointment.created' } })).toBe(1);
  });

  it('allows one booking and rejects the other when two staff share one exclusive resource at the same time', async () => {
    const setup = await setupBooking(ctx, 'race-resource@example.com', {
      extraStaff: true,
      resourceCount: 1,
    });
    const startsAt = localSlot(setup.date, '09:00');

    const [first, second] = await Promise.all([
      guestBook(
        ctx,
        targetFor(setup, startsAt, { staffId: setup.staff.id }),
        { email: 'resource-one@example.com' },
      ),
      guestBook(
        ctx,
        targetFor(setup, startsAt, { staffId: setup.staff2!.id }),
        { email: 'resource-two@example.com' },
      ),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const conflict = first.status === 409 ? first : second;
    expect(conflict.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(conflict.body.error.details).toMatchObject({ reason: 'RESOURCE_CONFLICT' });

    await ctx.app.get(NotificationOutboxService).dispatchPending();

    const appointments = await ctx.prisma.appointment.findMany({
      where: { businessId: setup.tenant.business.id },
    });
    expect(appointments).toHaveLength(1);
    const allocations = await ctx.prisma.appointmentResource.findMany({
      where: { businessId: setup.tenant.business.id, releasedAt: null },
    });
    expect(allocations).toHaveLength(1);
    expect(allocations[0]?.resourceId).toBe(setup.resources[0]!.id);
  });

  it('allows two staff members without a shared exclusive resource to be booked at the same time', async () => {
    const setup = await setupBooking(ctx, 'race-different-staff@example.com', { extraStaff: true });
    const startsAt = localSlot(setup.date, '09:00');

    const [first, second] = await Promise.all([
      guestBook(
        ctx,
        targetFor(setup, startsAt, { staffId: setup.staff.id }),
        { email: 'staff-one@example.com' },
      ),
      guestBook(
        ctx,
        targetFor(setup, startsAt, { staffId: setup.staff2!.id }),
        { email: 'staff-two@example.com' },
      ),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.appointment.id).not.toBe(second.body.appointment.id);

    await ctx.app.get(NotificationOutboxService).dispatchPending();

    const appointments = await ctx.prisma.appointment.findMany({
      where: { businessId: setup.tenant.business.id },
      orderBy: { staffId: 'asc' },
    });
    expect(appointments).toHaveLength(2);
    expect(new Set(appointments.map((item) => item.staffId)).size).toBe(2);
    const outbox = await ctx.prisma.notificationOutbox.findMany({
      where: { businessId: setup.tenant.business.id },
    });
    expect(outbox).toHaveLength(4);
    expect(outbox.filter((row) => row.eventType !== 'APPOINTMENT_REMINDER').every((row) => row.status === 'SENT')).toBe(true);
  });

  it('allows two different businesses to book the same time simultaneously', async () => {
    const setupA = await setupBooking(ctx, 'race-biz-a@example.com');
    const setupB = await setupBooking(ctx, 'race-biz-b@example.com');
    const startsAt = localSlot(setupA.date, '09:00');

    const [first, second] = await Promise.all([
      guestBook(ctx, targetFor(setupA, startsAt), { email: 'biz-a-guest@example.com' }),
      guestBook(ctx, targetFor(setupB, localSlot(setupB.date, '09:00')), { email: 'biz-b-guest@example.com' }),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(await ctx.prisma.appointment.count({ where: { businessId: setupA.tenant.business.id } })).toBe(1);
    expect(await ctx.prisma.appointment.count({ where: { businessId: setupB.tenant.business.id } })).toBe(1);
  });

  it('handles simultaneous identical Idempotency-Key requests without duplicate bookings or confirmation emails', async () => {
    const setup = await setupBooking(ctx, 'race-idempotency@example.com');
    const startsAt = localSlot(setup.date, '09:00');
    const target = targetFor(setup, startsAt);
    const customer = await createUserSession(ctx, 'idem-racer@example.com');
    const headers = { 'Idempotency-Key': 'race-idem-0001' };

    const [first, second] = await Promise.all([
      authBook(ctx, customer.accessToken, target, headers),
      authBook(ctx, customer.accessToken, target, headers),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.appointment.id).toBe(second.body.appointment.id);
    const replayedFlags = [first.headers['idempotency-replayed'], second.headers['idempotency-replayed']];
    expect(replayedFlags.filter((flag) => flag === 'true')).toHaveLength(1);
    expect(replayedFlags.filter((flag) => flag === undefined)).toHaveLength(1);
    // Authenticated bookings never return a guest management token.
    expect(first.body.managementToken).toBeUndefined();
    expect(second.body.managementToken).toBeUndefined();

    await ctx.app.get(NotificationOutboxService).dispatchPending();

    expect(
      await ctx.prisma.appointment.count({ where: { businessId: setup.tenant.business.id } }),
    ).toBe(1);
    expect(await ctx.prisma.bookingIdempotency.count()).toBe(1);
    expect(await ctx.prisma.notificationOutbox.count()).toBe(2);
    expect(
      await ctx.prisma.auditLog.count({ where: { action: 'appointment.created' } }),
    ).toBe(1);
    await ctx.app.get(NotificationOutboxService).dispatchPending();
    const confirmationEmails = ctx.emails.filter(
      (message) =>
        message.to === 'idem-racer@example.com' &&
        message.subject.includes(first.body.appointment.bookingReference),
    );
    expect(confirmationEmails).toHaveLength(1);
  });
});
