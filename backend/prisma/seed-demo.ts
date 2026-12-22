/**
 * Idempotent demo data for the demo owner account.
 *
 * It fills the demo account with three published businesses (beauty studio,
 * barbershop, clinic) including branches, opening hours, services, staff,
 * schedules, sample appointments and queue tickets. Safe to run again: rows
 * are matched by natural keys and refreshed in place, never duplicated, and
 * nothing is deleted.
 *
 * Run with: npm run db:seed-demo
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  AppointmentActorType,
  AppointmentHistoryEvent,
  AppointmentStatus,
  BusinessRole,
  QueueActorType,
  QueueTicketHistoryEvent,
  QueueTicketStatus,
} from '../src/generated/prisma/enums.js';

const DATABASE_URL = process.env.DATABASE_URL?.trim();
if (!DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env first.');
}

const DEMO_EMAIL = (process.env.DEMO_EMAIL?.trim() || 'demo@slotwise.local').toLowerCase();
const TIMEZONE = 'Africa/Addis_Ababa';
const UTC_OFFSET = '+03:00';

interface ServiceDef {
  name: string;
  description: string;
  durationMinutes: number;
  priceAmount: number;
}

interface StaffDef {
  name: string;
  email: string;
  phone: string;
  title: string;
  services: string[];
}

interface AppointmentDef {
  key: string;
  dayOffset: number;
  time: string;
  serviceName: string;
  staffName: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  status: AppointmentStatus;
  notes?: string;
}

interface QueueDef {
  ticketNumber: number;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  staffName: string;
  status: QueueTicketStatus;
  estimatedWaitMinutes?: number;
}

interface BusinessDef {
  name: string;
  /** Existing business name to rename on first run (keeps the seeded demo business). */
  renameFrom?: string;
  categorySlug: string;
  address: string;
  branchName: string;
  hours: Array<{ dayOfWeek: number; opensAt: string; closesAt: string }>;
  services: ServiceDef[];
  staff: StaffDef[];
  appointments: AppointmentDef[];
  queue: QueueDef[];
  referencePrefix: string;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6];
const OPEN_09_20 = WEEKDAYS.map((dayOfWeek) => ({ dayOfWeek, opensAt: '09:00', closesAt: '20:00' }));
const OPEN_09_19 = WEEKDAYS.map((dayOfWeek) => ({ dayOfWeek, opensAt: '09:00', closesAt: '19:00' }));
const CLINIC_HOURS = [
  ...[1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, opensAt: '08:00', closesAt: '18:00' })),
  { dayOfWeek: 6, opensAt: '08:00', closesAt: '13:00' },
];

const BUSINESSES: BusinessDef[] = [
  {
    name: 'Aurora Beauty Studio',
    renameFrom: 'Demo Business',
    categorySlug: 'beauty-wellness',
    address: 'Bole Road, Addis Ababa',
    branchName: 'Bole Studio',
    hours: OPEN_09_20,
    services: [
      { name: 'Signature Haircut & Style', description: 'Consultation, precision cut and finish.', durationMinutes: 60, priceAmount: 4500 },
      { name: 'Balayage & Tone', description: 'Hand-painted colour with gloss and blow-dry.', durationMinutes: 120, priceAmount: 12000 },
      { name: 'Deep Tissue Massage', description: 'Full-body therapeutic massage.', durationMinutes: 60, priceAmount: 7500 },
      { name: 'Classic Manicure', description: 'Shaping, cuticle care and polish.', durationMinutes: 45, priceAmount: 3000 },
    ],
    staff: [
      { name: 'Alex Rivera', email: 'alex@aurora.example', phone: '+251911000101', title: 'Senior Stylist', services: ['Signature Haircut & Style', 'Balayage & Tone'] },
      { name: 'Jamie Chen', email: 'jamie@aurora.example', phone: '+251911000102', title: 'Colour Specialist', services: ['Balayage & Tone', 'Signature Haircut & Style'] },
      { name: 'Sara Bekele', email: 'sara@aurora.example', phone: '+251911000103', title: 'Massage Therapist', services: ['Deep Tissue Massage', 'Classic Manicure'] },
    ],
    appointments: [
      { key: 'T1', dayOffset: 0, time: '10:00', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', customerName: 'Mekdes Alemu', customerEmail: 'mekdes@example.com', customerPhone: '+251911111001', status: 'CONFIRMED', notes: 'Prefers layers.' },
      { key: 'T2', dayOffset: 0, time: '14:00', serviceName: 'Balayage & Tone', staffName: 'Jamie Chen', customerName: 'Hanna Girma', customerEmail: 'hanna@example.com', customerPhone: '+251911111002', status: 'CONFIRMED' },
      { key: 'T3', dayOffset: 0, time: '16:30', serviceName: 'Deep Tissue Massage', staffName: 'Sara Bekele', customerName: 'Dawit Tesfaye', customerEmail: 'dawit@example.com', customerPhone: '+251911111003', status: 'CONFIRMED' },
      { key: 'U1', dayOffset: 1, time: '11:00', serviceName: 'Classic Manicure', staffName: 'Sara Bekele', customerName: 'Liya Haile', customerEmail: 'liya@example.com', customerPhone: '+251911111004', status: 'CONFIRMED' },
      { key: 'U2', dayOffset: 2, time: '15:00', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', customerName: 'Nahom Fikru', customerEmail: 'nahom@example.com', customerPhone: '+251911111005', status: 'CONFIRMED' },
      { key: 'U3', dayOffset: 4, time: '12:30', serviceName: 'Balayage & Tone', staffName: 'Jamie Chen', customerName: 'Selam Wolde', customerEmail: 'selam@example.com', customerPhone: '+251911111006', status: 'CONFIRMED' },
      { key: 'P1', dayOffset: -1, time: '10:00', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', customerName: 'Yonas Abebe', customerEmail: 'yonas@example.com', customerPhone: '+251911111007', status: 'COMPLETED' },
      { key: 'P2', dayOffset: -2, time: '14:00', serviceName: 'Deep Tissue Massage', staffName: 'Sara Bekele', customerName: 'Bethel Assefa', customerEmail: 'bethel@example.com', customerPhone: '+251911111008', status: 'COMPLETED' },
      { key: 'P3', dayOffset: -3, time: '11:00', serviceName: 'Classic Manicure', staffName: 'Sara Bekele', customerName: 'Ruth Kebede', customerEmail: 'ruth@example.com', customerPhone: '+251911111009', status: 'CANCELLED' },
      { key: 'P4', dayOffset: -5, time: '09:30', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', customerName: 'Samuel Desta', customerEmail: 'samuel@example.com', customerPhone: '+251911111010', status: 'NO_SHOW' },
    ],
    queue: [
      { ticketNumber: 1, customerName: 'Meron Tadesse', customerPhone: '+251922000001', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', status: 'SERVING', estimatedWaitMinutes: 0 },
      { ticketNumber: 2, customerName: 'Kalkidan Mengistu', customerPhone: '+251922000002', serviceName: 'Classic Manicure', staffName: 'Sara Bekele', status: 'CALLED', estimatedWaitMinutes: 5 },
      { ticketNumber: 3, customerName: 'Abel Shimelis', customerPhone: '+251922000003', serviceName: 'Signature Haircut & Style', staffName: 'Alex Rivera', status: 'WAITING', estimatedWaitMinutes: 25 },
      { ticketNumber: 4, customerName: 'Tigist Alemu', customerPhone: '+251922000004', serviceName: 'Balayage & Tone', staffName: 'Jamie Chen', status: 'WAITING', estimatedWaitMinutes: 40 },
      { ticketNumber: 5, customerName: 'Fitsum Bekele', customerPhone: '+251922000005', serviceName: 'Deep Tissue Massage', staffName: 'Sara Bekele', status: 'WAITING', estimatedWaitMinutes: 55 },
      { ticketNumber: 6, customerName: 'Eden Teshome', customerPhone: '+251922000006', serviceName: 'Classic Manicure', staffName: 'Sara Bekele', status: 'COMPLETED', estimatedWaitMinutes: 0 },
    ],
    referencePrefix: 'AUR',
  },
  {
    name: 'WEXA Barbershop',
    categorySlug: 'beauty-wellness',
    address: 'Piassa, Addis Ababa',
    branchName: 'Piassa Shop',
    hours: OPEN_09_19,
    services: [
      { name: 'Fade Cut', description: 'Skin fade with styling.', durationMinutes: 30, priceAmount: 1200 },
      { name: 'Beard Trim', description: 'Shape and line-up with hot towel.', durationMinutes: 20, priceAmount: 800 },
      { name: 'Hot Towel Shave', description: 'Traditional straight-razor shave.', durationMinutes: 30, priceAmount: 1500 },
    ],
    staff: [
      { name: 'Marcus Taye', email: 'marcus@wexa.example', phone: '+251911000201', title: 'Master Barber', services: ['Fade Cut', 'Beard Trim', 'Hot Towel Shave'] },
      { name: 'Yonas Kebede', email: 'yonas.k@wexa.example', phone: '+251911000202', title: 'Barber', services: ['Fade Cut', 'Beard Trim'] },
    ],
    appointments: [
      { key: 'T1', dayOffset: 0, time: '10:30', serviceName: 'Fade Cut', staffName: 'Marcus Taye', customerName: 'Bereket Solomon', customerEmail: 'bereket@example.com', customerPhone: '+251933000001', status: 'CONFIRMED' },
      { key: 'T2', dayOffset: 0, time: '13:00', serviceName: 'Hot Towel Shave', staffName: 'Marcus Taye', customerName: 'Henok Ayele', customerEmail: 'henok@example.com', customerPhone: '+251933000002', status: 'CONFIRMED' },
      { key: 'U1', dayOffset: 1, time: '16:00', serviceName: 'Beard Trim', staffName: 'Yonas Kebede', customerName: 'Kaleb Getachew', customerEmail: 'kaleb@example.com', customerPhone: '+251933000003', status: 'CONFIRMED' },
      { key: 'P1', dayOffset: -1, time: '11:00', serviceName: 'Fade Cut', staffName: 'Marcus Taye', customerName: 'Daniel Mulu', customerEmail: 'daniel@example.com', customerPhone: '+251933000004', status: 'COMPLETED' },
      { key: 'P2', dayOffset: -4, time: '15:00', serviceName: 'Beard Trim', staffName: 'Yonas Kebede', customerName: 'Elias Fekadu', customerEmail: 'elias@example.com', customerPhone: '+251933000005', status: 'CANCELLED' },
    ],
    queue: [
      { ticketNumber: 1, customerName: 'Getachew Alemu', customerPhone: '+251944000001', serviceName: 'Fade Cut', staffName: 'Marcus Taye', status: 'SERVING', estimatedWaitMinutes: 0 },
      { ticketNumber: 2, customerName: 'Natnael Girma', customerPhone: '+251944000002', serviceName: 'Beard Trim', staffName: 'Yonas Kebede', status: 'WAITING', estimatedWaitMinutes: 15 },
      { ticketNumber: 3, customerName: 'Sami Tesfaye', customerPhone: '+251944000003', serviceName: 'Hot Towel Shave', staffName: 'Marcus Taye', status: 'WAITING', estimatedWaitMinutes: 30 },
    ],
    referencePrefix: 'WEX',
  },
  {
    name: 'City Care Clinic',
    categorySlug: 'health-medical',
    address: 'Kazanchis, Addis Ababa',
    branchName: 'Main Clinic',
    hours: CLINIC_HOURS,
    services: [
      { name: 'General Consultation', description: 'GP consultation and care plan.', durationMinutes: 30, priceAmount: 5000 },
      { name: 'Dental Cleaning', description: 'Scaling, polishing and check-up.', durationMinutes: 45, priceAmount: 6000 },
      { name: 'Physiotherapy Session', description: 'Assessment and guided physiotherapy.', durationMinutes: 60, priceAmount: 8000 },
    ],
    staff: [
      { name: 'Dr. Martin DuPont', email: 'martin@citycare.example', phone: '+251911000301', title: 'General Practitioner', services: ['General Consultation', 'Physiotherapy Session'] },
      { name: 'Hannah Lee', email: 'hannah@citycare.example', phone: '+251911000302', title: 'Dental Hygienist', services: ['Dental Cleaning'] },
    ],
    appointments: [
      { key: 'T1', dayOffset: 0, time: '09:00', serviceName: 'General Consultation', staffName: 'Dr. Martin DuPont', customerName: 'Lemlem Assefa', customerEmail: 'lemlem@example.com', customerPhone: '+251955000001', status: 'CONFIRMED' },
      { key: 'T2', dayOffset: 0, time: '11:30', serviceName: 'Dental Cleaning', staffName: 'Hannah Lee', customerName: 'Tamirat Bekele', customerEmail: 'tamirat@example.com', customerPhone: '+251955000002', status: 'CONFIRMED' },
      { key: 'U1', dayOffset: 1, time: '10:00', serviceName: 'Physiotherapy Session', staffName: 'Dr. Martin DuPont', customerName: 'Aster Nigussie', customerEmail: 'aster@example.com', customerPhone: '+251955000003', status: 'CONFIRMED' },
      { key: 'U2', dayOffset: 3, time: '14:30', serviceName: 'General Consultation', staffName: 'Dr. Martin DuPont', customerName: 'Tewodros Kassahun', customerEmail: 'tewodros@example.com', customerPhone: '+251955000004', status: 'CONFIRMED' },
      { key: 'P1', dayOffset: -1, time: '09:30', serviceName: 'Dental Cleaning', staffName: 'Hannah Lee', customerName: 'Genet Haile', customerEmail: 'genet@example.com', customerPhone: '+251955000005', status: 'COMPLETED' },
      { key: 'P2', dayOffset: -3, time: '13:00', serviceName: 'General Consultation', staffName: 'Dr. Martin DuPont', customerName: 'Fikru Desta', customerEmail: 'fikru@example.com', customerPhone: '+251955000006', status: 'NO_SHOW' },
    ],
    queue: [
      { ticketNumber: 1, customerName: 'Zewditu Alemayehu', customerPhone: '+251966000001', serviceName: 'General Consultation', staffName: 'Dr. Martin DuPont', status: 'SERVING', estimatedWaitMinutes: 0 },
      { ticketNumber: 2, customerName: 'Belayneh Tadesse', customerPhone: '+251966000002', serviceName: 'Dental Cleaning', staffName: 'Hannah Lee', status: 'CALLED', estimatedWaitMinutes: 5 },
      { ticketNumber: 3, customerName: 'Meseret Kassa', customerPhone: '+251966000003', serviceName: 'General Consultation', staffName: 'Dr. Martin DuPont', status: 'WAITING', estimatedWaitMinutes: 20 },
      { ticketNumber: 4, customerName: 'Eyob Tesfaye', customerPhone: '+251966000004', serviceName: 'Physiotherapy Session', staffName: 'Dr. Martin DuPont', status: 'WAITING', estimatedWaitMinutes: 35 },
      { ticketNumber: 5, customerName: 'Hiwot Mulu', customerPhone: '+251966000005', serviceName: 'Dental Cleaning', staffName: 'Hannah Lee', status: 'WAITING', estimatedWaitMinutes: 45 },
    ],
    referencePrefix: 'MED',
  },
];

function addDays(dateStr: string, days: number): string {
  const parts = dateStr.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function todayInTimezone(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function localInstant(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00${UTC_OFFSET}`);
}

function makeReference(prefix: string, key: string): string {
  return `${prefix}-DEMO-${key}`.slice(0, 32);
}

function makeSlug(name: string): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '') || 'business';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

async function main(): Promise<void> {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

  try {
    const owner = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    if (!owner) {
      throw new Error(
        `Demo user ${DEMO_EMAIL} was not found. Create the demo account first (see backend/README.md).`,
      );
    }

    const today = todayInTimezone();

    for (const def of BUSINESSES) {
      const category = await prisma.category.findUnique({ where: { slug: def.categorySlug } });
      if (!category) {
        throw new Error(`Category ${def.categorySlug} is missing. Run "npm run db:seed" first.`);
      }

      // 1. Business: reuse the old seeded "Demo Business" for Aurora on first run.
      let business = await prisma.business.findFirst({
        where: { name: def.name, members: { some: { userId: owner.id } } },
      });
      if (!business && def.renameFrom) {
        business = await prisma.business.findFirst({
          where: { name: def.renameFrom, members: { some: { userId: owner.id } } },
        });
      }
      if (!business) {
        business = await prisma.business.create({
          data: {
            name: def.name,
            slug: makeSlug(def.name),
            categoryId: category.id,
            timezone: TIMEZONE,
            createdByUserId: owner.id,
            emailNotificationsEnabled: true,
            appointmentReminderMinutes: 60,
          },
        });
        await prisma.businessMember.create({
          data: { businessId: business.id, userId: owner.id, role: BusinessRole.OWNER },
        });
      }

      business = await prisma.business.update({
        where: { id: business.id },
        data: {
          name: def.name,
          categoryId: category.id,
          timezone: TIMEZONE,
          emailNotificationsEnabled: true,
          appointmentReminderMinutes: 60,
          publishedAt: business.publishedAt ?? new Date(),
        },
      });

      // 2. Branch
      let branch = await prisma.branch.findFirst({
        where: { businessId: business.id, name: def.branchName },
      });
      if (!branch) {
        branch = await prisma.branch.create({
          data: {
            businessId: business.id,
            name: def.branchName,
            address: def.address,
            timezone: TIMEZONE,
            isActive: true,
          },
        });
      } else if (!branch.isActive) {
        branch = await prisma.branch.update({ where: { id: branch.id }, data: { isActive: true } });
      }

      // 3. Opening hours (create only when the branch has none)
      const existingHours = await prisma.branchOpeningHour.count({
        where: { businessId: business.id, branchId: branch.id },
      });
      if (existingHours === 0) {
        await prisma.branchOpeningHour.createMany({
          data: def.hours.map((h) => ({
            businessId: business.id,
            branchId: branch.id,
            dayOfWeek: h.dayOfWeek,
            opensAt: h.opensAt,
            closesAt: h.closesAt,
          })),
        });
      }

      // 4. Services + branch assignment
      const serviceByName = new Map<string, { id: string; durationMinutes: number; priceAmount: number }>();
      for (const svc of def.services) {
        let service = await prisma.service.findFirst({
          where: { businessId: business.id, name: svc.name },
        });
        if (!service) {
          service = await prisma.service.create({
            data: {
              businessId: business.id,
              name: svc.name,
              description: svc.description,
              durationMinutes: svc.durationMinutes,
              priceAmount: svc.priceAmount,
              currency: 'USD',
              isActive: true,
            },
          });
        } else {
          service = await prisma.service.update({
            where: { id: service.id },
            data: {
              description: svc.description,
              durationMinutes: svc.durationMinutes,
              priceAmount: svc.priceAmount,
              currency: 'USD',
              isActive: true,
            },
          });
        }
        serviceByName.set(svc.name, service);

        await prisma.serviceBranch.upsert({
          where: {
            businessId_serviceId_branchId: {
              businessId: business.id,
              serviceId: service.id,
              branchId: branch.id,
            },
          },
          update: {},
          create: { businessId: business.id, serviceId: service.id, branchId: branch.id },
        });
      }

      // 5. Staff + branch, qualifications, working hours
      const staffByName = new Map<string, { id: string; name: string }>();
      for (const person of def.staff) {
        let staff = await prisma.staffProfile.findFirst({
          where: { businessId: business.id, name: person.name },
        });
        if (!staff) {
          staff = await prisma.staffProfile.create({
            data: {
              businessId: business.id,
              name: person.name,
              email: person.email,
              phone: person.phone,
              title: person.title,
              isActive: true,
            },
          });
        } else if (!staff.isActive) {
          staff = await prisma.staffProfile.update({ where: { id: staff.id }, data: { isActive: true } });
        }
        staffByName.set(person.name, staff);

        await prisma.staffBranch.upsert({
          where: {
            businessId_staffId_branchId: {
              businessId: business.id,
              staffId: staff.id,
              branchId: branch.id,
            },
          },
          update: {},
          create: { businessId: business.id, staffId: staff.id, branchId: branch.id },
        });

        for (const serviceName of person.services) {
          const service = serviceByName.get(serviceName);
          if (!service) continue;
          await prisma.staffService.upsert({
            where: {
              businessId_staffId_serviceId: {
                businessId: business.id,
                staffId: staff.id,
                serviceId: service.id,
              },
            },
            update: {},
            create: { businessId: business.id, staffId: staff.id, serviceId: service.id },
          });
        }

        for (const hour of def.hours) {
          const existingWorking = await prisma.staffWorkingHour.findFirst({
            where: {
              businessId: business.id,
              staffId: staff.id,
              branchId: branch.id,
              dayOfWeek: hour.dayOfWeek,
              startTime: hour.opensAt,
              endTime: hour.closesAt,
            },
          });
          if (!existingWorking) {
            await prisma.staffWorkingHour.create({
              data: {
                businessId: business.id,
                staffId: staff.id,
                branchId: branch.id,
                dayOfWeek: hour.dayOfWeek,
                startTime: hour.opensAt,
                endTime: hour.closesAt,
              },
            });
          }
        }
      }

      // 6. Sample appointments (upserted by deterministic booking reference so the
      // dates stay close to today on every run without creating duplicates).
      for (const appt of def.appointments) {
        const service = serviceByName.get(appt.serviceName);
        const staff = staffByName.get(appt.staffName);
        if (!service || !staff) continue;

        const bookingReference = makeReference(def.referencePrefix, appt.key);
        const dateStr = addDays(today, appt.dayOffset);
        const startsAt = localInstant(dateStr, appt.time);
        const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
        const now = new Date();
        const cancelledAt = appt.status === 'CANCELLED' ? new Date(startsAt.getTime() - 86_400_000) : null;
        const completedAt = appt.status === 'COMPLETED' ? endsAt : null;
        const noShowAt = appt.status === 'NO_SHOW' ? startsAt : null;

        const data = {
          businessId: business.id,
          branchId: branch.id,
          serviceId: service.id,
          staffId: staff.id,
          status: appt.status,
          startsAt,
          endsAt,
          occupiedStartsAt: startsAt,
          occupiedEndsAt: endsAt,
          timezone: TIMEZONE,
          branchName: branch.name,
          serviceName: appt.serviceName,
          staffName: staff.name,
          serviceDurationMinutes: service.durationMinutes,
          preBufferMinutes: 0,
          postBufferMinutes: 0,
          priceAmount: service.priceAmount,
          currency: 'USD',
          customerName: appt.customerName,
          customerEmail: appt.customerEmail,
          customerPhone: appt.customerPhone,
          customerNotes: appt.notes ?? null,
          isGuest: false,
          cancellationReason: appt.status === 'CANCELLED' ? 'Changed plans' : null,
          cancelledAt,
          completedAt,
          noShowAt,
          createdAt: new Date(Math.min(startsAt.getTime() - 86_400_000, now.getTime())),
        };

        const existing = await prisma.appointment.findUnique({ where: { bookingReference } });
        const appointment = existing
          ? await prisma.appointment.update({ where: { bookingReference }, data })
          : await prisma.appointment.create({ data: { ...data, bookingReference } });

        const historyCount = await prisma.appointmentHistory.count({
          where: { businessId: business.id, appointmentId: appointment.id },
        });
        if (historyCount === 0) {
          await prisma.appointmentHistory.create({
            data: {
              businessId: business.id,
              appointmentId: appointment.id,
              event: AppointmentHistoryEvent.CREATED,
              toStatus: 'CONFIRMED',
              actorType: AppointmentActorType.GUEST,
              metadata: { source: 'demo-seed' },
            },
          });
          if (appt.status !== 'CONFIRMED') {
            await prisma.appointmentHistory.create({
              data: {
                businessId: business.id,
                appointmentId: appointment.id,
                event: AppointmentHistoryEvent.STATUS_CHANGED,
                fromStatus: 'CONFIRMED',
                toStatus: appt.status,
                actorType: AppointmentActorType.BUSINESS_MEMBER,
                actorUserId: owner.id,
                metadata: { source: 'demo-seed' },
              },
            });
          }
        }
      }

      // 7. Queue tickets (upserted by branch + ticket number)
      for (const ticket of def.queue) {
        const service = serviceByName.get(ticket.serviceName);
        const staff = staffByName.get(ticket.staffName);
        if (!service || !staff) continue;

        const now = new Date();
        const createdAt = new Date(now.getTime() - (7 - ticket.ticketNumber) * 12 * 60_000);
        const data = {
          businessId: business.id,
          branchId: branch.id,
          serviceId: service.id,
          staffId: staff.id,
          ticketNumber: ticket.ticketNumber,
          customerName: ticket.customerName,
          customerEmail: null,
          customerPhone: ticket.customerPhone,
          status: ticket.status,
          notes: null,
          estimatedWaitMinutes: ticket.estimatedWaitMinutes ?? null,
          calledAt: ticket.status === 'CALLED' || ticket.status === 'SERVING' || ticket.status === 'COMPLETED' ? now : null,
          startedAt: ticket.status === 'SERVING' || ticket.status === 'COMPLETED' ? now : null,
          completedAt: ticket.status === 'COMPLETED' ? now : null,
          skippedAt: null,
          cancelledAt: null,
          cancellationReason: null,
          createdAt,
        };

        const existing = await prisma.queueTicket.findUnique({
          where: {
            businessId_branchId_ticketNumber: {
              businessId: business.id,
              branchId: branch.id,
              ticketNumber: ticket.ticketNumber,
            },
          },
        });

        const saved = existing
          ? await prisma.queueTicket.update({ where: { id: existing.id }, data })
          : await prisma.queueTicket.create({ data });

        const historyCount = await prisma.queueTicketHistory.count({
          where: { businessId: business.id, queueTicketId: saved.id },
        });
        if (historyCount === 0) {
          await prisma.queueTicketHistory.create({
            data: {
              businessId: business.id,
              queueTicketId: saved.id,
              event: QueueTicketHistoryEvent.CREATED,
              toStatus: 'WAITING',
              actorType: QueueActorType.GUEST,
              metadata: { source: 'demo-seed' },
            },
          });
        }
      }

      console.log(
        `${def.name}: branch "${branch.name}", ${def.services.length} services, ${def.staff.length} staff, ${def.appointments.length} appointments, ${def.queue.length} queue tickets.`,
      );
    }

    console.log(`Demo data ready for ${DEMO_EMAIL}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Demo seed failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
