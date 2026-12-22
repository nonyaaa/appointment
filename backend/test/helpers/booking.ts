import request from 'supertest';
import type { TestApp } from './test-app.js';
import { apiFor, createTenant, expectStatus, type Tenant } from './config.js';
import { createUserSession, server } from './http.js';
import {
  addLocalDays,
  formatZonedDate,
  isoDayOfWeek,
  localTimeToUtc,
} from '../../src/common/time/timezone.js';

export const DEFAULT_TIMEZONE = 'Africa/Addis_Ababa';

/** Next local Monday (strictly future) so booking tests never hit past-time checks. */
export function nextFutureLocalDate(weeksAhead = 1, timeZone: string = DEFAULT_TIMEZONE): string {
  const today = formatZonedDate(new Date(), timeZone);
  const dayOfWeek = isoDayOfWeek(today);
  const daysUntilNextMonday = (8 - dayOfWeek) % 7 || 7;
  return addLocalDays(today, daysUntilNextMonday + (weeksAhead - 1) * 7);
}

export function localSlot(date: string, time: string, timeZone: string = DEFAULT_TIMEZONE): string {
  return localTimeToUtc(date, time, timeZone).toISOString();
}

export interface BookingSetupOptions {
  business?: Record<string, unknown>;
  branchTimezone?: string;
  weeksAhead?: number;
  date?: string;
  openingHours?: Array<{ dayOfWeek: number; opensAt: string; closesAt: string }>;
  workingHours?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  service?: Record<string, unknown>;
  extraStaff?: boolean;
  resourceCount?: number;
  staffName?: string;
}

export interface SetupStaff {
  id: string;
  name: string;
}

export interface SetupResource {
  id: string;
  name: string;
}

export interface BookingSetup {
  tenant: Tenant;
  api: ReturnType<typeof apiFor>;
  pathBase: string;
  branch: { id: string; name: string; timezone: string };
  service: { id: string; name: string };
  staff: SetupStaff;
  staff2: SetupStaff | null;
  resources: SetupResource[];
  date: string;
}

export async function setupBooking(
  ctx: TestApp,
  email: string,
  options: BookingSetupOptions = {},
): Promise<BookingSetup> {
  const tenant = await createTenant(ctx, email);
  const api = apiFor(ctx, tenant.session.accessToken);
  const pathBase = `/api/v1/businesses/${tenant.business.id}`;

  if (options.business && Object.keys(options.business).length > 0) {
    expectStatus(
      await api.patch(pathBase).send(options.business),
      200,
      'update business settings',
    );
  }

  const branch = expectStatus(
    await api
      .post(`${pathBase}/branches`)
      .send({ name: 'Main Branch', ...(options.branchTimezone ? { timezone: options.branchTimezone } : {}) }),
    201,
    'create branch',
  ).body.branch as { id: string; name: string; timezone: string };

  const date = options.date ?? nextFutureLocalDate(options.weeksAhead ?? 1, branch.timezone);
  const dayOfWeek = isoDayOfWeek(date);

  expectStatus(
    await api.put(`${pathBase}/branches/${branch.id}/opening-hours`).send({
      intervals: options.openingHours ?? [{ dayOfWeek, opensAt: '09:00', closesAt: '17:00' }],
    }),
    200,
    'set opening hours',
  );

  const service = expectStatus(
    await api.post(`${pathBase}/services`).send({
      name: 'Consultation',
      durationMinutes: 60,
      preBufferMinutes: 0,
      postBufferMinutes: 0,
      priceAmount: 25000,
      currency: 'ETB',
      ...(options.service ?? {}),
    }),
    201,
    'create service',
  ).body.service as { id: string; name: string };
  expectStatus(
    await api.post(`${pathBase}/services/${service.id}/branches`).send({ branchId: branch.id }),
    201,
    'assign service',
  );

  const createStaff = async (name: string): Promise<SetupStaff> => {
    const staff = expectStatus(
      await api.post(`${pathBase}/staff`).send({ name }),
      201,
      'create staff',
    ).body.staff as SetupStaff;
    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/branches`).send({ branchId: branch.id }),
      201,
      'assign staff',
    );
    expectStatus(
      await api.post(`${pathBase}/staff/${staff.id}/services`).send({ serviceId: service.id }),
      201,
      'qualify staff',
    );
    const working = options.workingHours ?? [{ dayOfWeek, startTime: '09:00', endTime: '17:00' }];
    for (const entry of working) {
      expectStatus(
        await api.post(`${pathBase}/staff/${staff.id}/working-hours`).send({ branchId: branch.id, ...entry }),
        201,
        'add working hours',
      );
    }
    return staff;
  };

  const staff = await createStaff(options.staffName ?? 'Staff One');
  const staff2 = options.extraStaff ? await createStaff('Staff Two') : null;

  const resources: SetupResource[] = [];
  for (let index = 0; index < (options.resourceCount ?? 0); index += 1) {
    const resource = expectStatus(
      await api.post(`${pathBase}/resources`).send({
        name: `Room ${index + 1}`,
        type: 'room',
        branchId: branch.id,
      }),
      201,
      'create resource',
    ).body.resource as SetupResource;
    expectStatus(
      await api.post(`${pathBase}/resources/${resource.id}/service-branches`).send({
        serviceId: service.id,
        branchId: branch.id,
      }),
      201,
      'assign resource service-branch',
    );
    resources.push({ id: resource.id, name: resource.name });
  }

  return { tenant, api, pathBase, branch, service, staff, staff2, resources, date };
}

export interface BookingTarget {
  businessId: string;
  branchId: string;
  serviceId: string;
  staffId?: string;
  startsAt: string;
  customerNotes?: string;
}

export function targetFor(
  setup: BookingSetup,
  startsAt: string,
  overrides: Partial<BookingTarget> = {},
): BookingTarget {
  return {
    businessId: setup.tenant.business.id,
    branchId: setup.branch.id,
    serviceId: setup.service.id,
    ...overrides,
    startsAt,
  };
}

function applyHeaders(req: request.Test, headers: Record<string, string>): request.Test {
  for (const [name, value] of Object.entries(headers)) {
    req.set(name, value);
  }
  return req;
}

/**
 * Books as a signed-in customer. Customer accounts are required to book, so
 * this helper creates (or logs into) an account for the given email first.
 * The name and phone options are kept only for call-site compatibility.
 */
export async function guestBook(
  ctx: TestApp,
  target: BookingTarget,
  guest: { name?: string; email?: string; phone?: string } = {},
  headers: Record<string, string> = {},
): Promise<request.Response> {
  const session = await createUserSession(ctx, guest.email ?? 'guest@example.com');
  return authBook(ctx, session.accessToken, target, headers);
}

export function authBook(
  ctx: TestApp,
  accessToken: string,
  target: BookingTarget,
  headers: Record<string, string> = {},
): request.Test {
  return applyHeaders(
    request(server(ctx)).post('/api/v1/appointments').set('Authorization', `Bearer ${accessToken}`),
    headers,
  ).send(target);
}

export async function fetchDayAvailability(
  setup: BookingSetup,
  date: string = setup.date,
  staffId?: string,
): Promise<{
  summary: { totalSlots: number; hasAvailability: boolean; reasonCodes: string[] };
  appointmentConflictCheck: { implemented: boolean; note: string };
  days: Array<{
    date: string;
    closed: boolean;
    reasonCodes: string[];
    slots: Array<{ start: string; end: string; localStart: string; staffIds: string[] }>;
  }>;
}> {
  const query = new URLSearchParams({
    branchId: setup.branch.id,
    serviceId: setup.service.id,
    from: date,
    to: date,
  });
  if (staffId) {
    query.set('staffId', staffId);
  }
  const response = await setup.api.get(`${setup.pathBase}/availability?${query.toString()}`);
  expectStatus(response, 200, 'availability');
  return response.body;
}
