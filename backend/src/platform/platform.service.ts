import { Injectable } from '@nestjs/common';
import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiError } from '../common/errors/api-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PlatformPermission, PlatformRole } from '../generated/prisma/enums.js';

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async overview() {
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalBusinesses,
      publishedBusinesses,
      suspendedBusinesses,
      totalUsers,
      suspendedUsers,
      totalAppointments,
      totalQueueTickets,
      businessesByMonth,
    ] = await Promise.all([
      this.prisma.business.count(),
      this.prisma.business.count({ where: { publishedAt: { not: null }, suspendedAt: null } }),
      this.prisma.business.count({ where: { suspendedAt: { not: null } } }),
      this.prisma.user.count(),
      this.prisma.user.count({ where: { suspendedAt: { not: null } } }),
      this.prisma.appointment.count(),
      this.prisma.queueTicket.count(),
      this.prisma.business.groupBy({
        by: ['createdAt'],
        _count: { _all: true },
        where: { createdAt: { gte: sixMonthsAgo } },
      }),
    ]);

    // Aggregate business creation by month.
    const trendMap = new Map<string, number>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      trendMap.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, 0);
    }
    for (const row of businessesByMonth) {
      const d = new Date(row.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (trendMap.has(key)) {
        trendMap.set(key, (trendMap.get(key) ?? 0) + row._count._all);
      }
    }
    const businessGrowth = Array.from(trendMap.entries()).map(([month, count]) => ({ month, count }));

    return {
      totalBusinesses,
      publishedBusinesses,
      suspendedBusinesses,
      totalUsers,
      suspendedUsers,
      totalAppointments,
      totalQueueTickets,
      businessGrowth,
    };
  }

  async listBusinesses(opts: { q?: string; status?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const where: Prisma.BusinessWhereInput = {};
    if (opts.q) {
      where.OR = [
        { name: { contains: opts.q, mode: 'insensitive' } },
        { slug: { contains: opts.q, mode: 'insensitive' } },
      ];
    }
    if (opts.status === 'published') where.publishedAt = { not: null };
    if (opts.status === 'unpublished') where.publishedAt = null;
    if (opts.status === 'suspended') where.suspendedAt = { not: null };

    const [total, items] = await Promise.all([
      this.prisma.business.count({ where }),
      this.prisma.business.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          name: true,
          slug: true,
          categoryId: true,
          category: { select: { name: true, slug: true } },
          publishedAt: true,
          suspendedAt: true,
          suspendedReason: true,
          rejectedAt: true,
          rejectedReason: true,
          createdAt: true,
          updatedAt: true,
          createdByUserId: true,
          createdBy: { select: { id: true, email: true, name: true } },
          _count: { select: { members: true, appointments: true, queueTickets: true } },
        },
      }),
    ]);

    return {
      total,
      page,
      pageSize,
      businesses: items.map((b) => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        category: b.category,
        published: !!b.publishedAt,
        publishedAt: b.publishedAt?.toISOString() ?? null,
        suspended: !!b.suspendedAt,
        suspendedAt: b.suspendedAt?.toISOString() ?? null,
        suspendedReason: b.suspendedReason,
        rejected: !!b.rejectedAt,
        rejectedAt: b.rejectedAt?.toISOString() ?? null,
        rejectedReason: b.rejectedReason,
        registrationDate: b.createdAt.toISOString(),
        createdAt: b.createdAt.toISOString(),
        createdBy: b.createdBy,
        memberCount: b._count.members,
        appointmentCount: b._count.appointments,
        queueTicketCount: b._count.queueTickets,
      })),
    };
  }

  async getBusiness(id: string) {
    const business = await this.prisma.business.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        categoryId: true,
        category: { select: { name: true, slug: true } },
        timezone: true,
        publishedAt: true,
        suspendedAt: true,
        suspendedReason: true,
        rejectedAt: true,
        rejectedReason: true,
        createdAt: true,
        updatedAt: true,
        createdBy: { select: { id: true, email: true, name: true } },
        members: {
          select: {
            id: true,
            role: true,
            createdAt: true,
            user: { select: { id: true, email: true, name: true, suspendedAt: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        _count: { select: { branches: true, services: true, appointments: true, queueTickets: true } },
      },
    });
    if (!business) throw new ApiError(404, 'NOT_FOUND', 'Business not found.');

    return {
      id: business.id,
      name: business.name,
      slug: business.slug,
      category: business.category,
      timezone: business.timezone,
      published: !!business.publishedAt,
      publishedAt: business.publishedAt?.toISOString() ?? null,
      suspended: !!business.suspendedAt,
      suspendedAt: business.suspendedAt?.toISOString() ?? null,
      suspendedReason: business.suspendedReason,
      rejected: !!business.rejectedAt,
      rejectedAt: business.rejectedAt?.toISOString() ?? null,
      rejectedReason: business.rejectedReason,
      registrationDate: business.createdAt.toISOString(),
      createdAt: business.createdAt.toISOString(),
      updatedAt: business.updatedAt.toISOString(),
      createdBy: business.createdBy,
      counts: business._count,
      memberships: business.members.map((m) => ({
        id: m.id,
        role: m.role,
        createdAt: m.createdAt.toISOString(),
        user: m.user,
      })),
    };
  }

  async suspendBusiness(id: string, reason: string | undefined, actorUserId: string) {
    const existing = await this.prisma.business.findUnique({ where: { id }, select: { id: true, suspendedAt: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Business not found.');
    if (existing.suspendedAt) throw new ApiError(409, 'CONFLICT', 'Business is already suspended.');
    return this.prisma.business.update({
      where: { id },
      data: { suspendedAt: new Date(), suspendedReason: reason ?? null },
      select: { id: true, suspendedAt: true, suspendedReason: true },
    });
  }

  async reactivateBusiness(id: string) {
    const existing = await this.prisma.business.findUnique({ where: { id }, select: { id: true, suspendedAt: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Business not found.');
    if (!existing.suspendedAt) throw new ApiError(409, 'CONFLICT', 'Business is not suspended.');
    return this.prisma.business.update({
      where: { id },
      data: { suspendedAt: null, suspendedReason: null },
      select: { id: true, suspendedAt: true, suspendedReason: true },
    });
  }

  async setBusinessPublished(id: string, published: boolean) {
    const existing = await this.prisma.business.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Business not found.');
    return this.prisma.business.update({
      where: { id },
      data: published
        ? { publishedAt: new Date(), rejectedAt: null, rejectedReason: null }
        : { publishedAt: null },
      select: { id: true, publishedAt: true, rejectedAt: true, rejectedReason: true },
    });
  }

  async rejectBusiness(id: string, reason: string | undefined, actorUserId: string) {
    const existing = await this.prisma.business.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Business not found.');
    return this.prisma.business.update({
      where: { id },
      data: { publishedAt: null, rejectedAt: new Date(), rejectedReason: reason ?? null },
      select: { id: true, publishedAt: true, rejectedAt: true, rejectedReason: true },
    });
  }

  async listUsers(opts: { q?: string; status?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const where: Prisma.UserWhereInput = {};
    if (opts.q) {
      where.OR = [
        { email: { contains: opts.q, mode: 'insensitive' } },
        { name: { contains: opts.q, mode: 'insensitive' } },
      ];
    }
    if (opts.status === 'suspended') where.suspendedAt = { not: null };
    if (opts.status === 'active') where.suspendedAt = null;

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          emailVerifiedAt: true,
          platformRole: true,
          suspendedAt: true,
          suspendedReason: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { memberships: true } },
        },
      }),
    ]);

    return {
      total,
      page,
      pageSize,
      users: items.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        phone: u.phone,
        emailVerified: !!u.emailVerifiedAt,
        platformRole: u.platformRole,
        suspended: !!u.suspendedAt,
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        suspendedReason: u.suspendedReason,
        registrationDate: u.createdAt.toISOString(),
        createdAt: u.createdAt.toISOString(),
        membershipCount: u._count.memberships,
      })),
    };
  }

  async getUser(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        emailVerifiedAt: true,
        platformRole: true,
        suspendedAt: true,
        suspendedReason: true,
        createdAt: true,
        updatedAt: true,
        memberships: {
          select: {
            id: true,
            role: true,
            createdAt: true,
            business: { select: { id: true, name: true, slug: true, publishedAt: true, suspendedAt: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'User not found.');

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      emailVerified: !!user.emailVerifiedAt,
      platformRole: user.platformRole,
      suspended: !!user.suspendedAt,
      suspendedAt: user.suspendedAt?.toISOString() ?? null,
      suspendedReason: user.suspendedReason,
      registrationDate: user.createdAt.toISOString(),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      memberships: user.memberships.map((m) => ({
        id: m.id,
        role: m.role,
        createdAt: m.createdAt.toISOString(),
        business: m.business,
      })),
    };
  }

  async suspendUser(id: string, reason: string | undefined) {
    const existing = await this.prisma.user.findUnique({ where: { id }, select: { id: true, suspendedAt: true, platformRole: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'User not found.');
    if (existing.platformRole !== 'NONE') throw new ApiError(403, 'FORBIDDEN', 'Cannot suspend a platform administrator.');
    if (existing.suspendedAt) throw new ApiError(409, 'CONFLICT', 'User is already suspended.');
    return this.prisma.user.update({
      where: { id },
      data: { suspendedAt: new Date(), suspendedReason: reason ?? null },
      select: { id: true, suspendedAt: true, suspendedReason: true },
    });
  }

  async reactivateUser(id: string) {
    const existing = await this.prisma.user.findUnique({ where: { id }, select: { id: true, suspendedAt: true } });
    if (!existing) throw new ApiError(404, 'NOT_FOUND', 'User not found.');
    if (!existing.suspendedAt) throw new ApiError(409, 'CONFLICT', 'User is not suspended.');
    return this.prisma.user.update({
      where: { id },
      data: { suspendedAt: null, suspendedReason: null },
      select: { id: true, suspendedAt: true, suspendedReason: true },
    });
  }

  async getAdmin(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        platformRole: true,
        suspendedAt: true,
        createdAt: true,
        platformPermissions: { select: { permission: true } },
      },
    });
    if (!user || user.platformRole === 'NONE') throw new ApiError(404, 'NOT_FOUND', 'Platform administrator not found.');
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.platformRole,
      suspended: !!user.suspendedAt,
      suspendedAt: user.suspendedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      permissions: user.platformPermissions.map((p) => p.permission),
    };
  }

  async listAdmins() {
    const users = await this.prisma.user.findMany({
      where: { platformRole: { not: 'NONE' } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        name: true,
        platformRole: true,
        suspendedAt: true,
        createdAt: true,
        platformPermissions: { select: { permission: true } },
      },
    });
    return {
      total: users.length,
      admins: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.platformRole,
        suspended: !!u.suspendedAt,
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
        permissions: u.platformPermissions.map((p) => p.permission),
      })),
    };
  }

  async createAdmin(
    dto: { email: string; name?: string; password: string; role: PlatformRole; permissions?: PlatformPermission[] },
    actorUserId: string,
  ) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (existing) throw new ApiError(409, 'CONFLICT', 'An account with this email already exists.');
    const passwordHash = await this.passwords.hash(dto.password);
    const role = dto.role;
    const allPermissions = Object.values(PlatformPermission);
    const permissions =
      role === PlatformRole.SUPER_ADMIN
        ? allPermissions
        : dto.permissions && dto.permissions.length > 0
          ? dto.permissions
          : allPermissions;
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        name: dto.name ?? null,
        emailVerifiedAt: new Date(),
        platformRole: role,
      },
      select: { id: true },
    });
    await this.prisma.platformAdminPermission.createMany({
      data: permissions.map((permission) => ({
        userId: user.id,
        permission,
        grantedByUserId: actorUserId,
      })),
      skipDuplicates: true,
    });
    return this.getAdmin(user.id);
  }

  async updateAdmin(
    id: string,
    dto: { name?: string; role?: PlatformRole; permissions?: PlatformPermission[]; password?: string },
    actorUserId: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, platformRole: true },
    });
    if (!existing || existing.platformRole === 'NONE') throw new ApiError(404, 'NOT_FOUND', 'Platform administrator not found.');

    if (id === actorUserId && dto.role && dto.role !== existing.platformRole) {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot change your own role.');
    }
    if (id === actorUserId && dto.permissions) {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot change your own permissions.');
    }

    if (existing.platformRole === PlatformRole.SUPER_ADMIN && dto.role && dto.role !== PlatformRole.SUPER_ADMIN) {
      const superCount = await this.prisma.user.count({ where: { platformRole: PlatformRole.SUPER_ADMIN } });
      if (superCount <= 1) throw new ApiError(409, 'CONFLICT', 'Cannot demote the last super administrator.');
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name ?? null;
    if (dto.role !== undefined) data.platformRole = dto.role;
    if (dto.password !== undefined) data.passwordHash = await this.passwords.hash(dto.password);
    if (Object.keys(data).length > 0) {
      await this.prisma.user.update({ where: { id }, data });
    }

    if (dto.permissions) {
      await this.prisma.platformAdminPermission.deleteMany({ where: { userId: id } });
      await this.prisma.platformAdminPermission.createMany({
        data: dto.permissions.map((permission) => ({
          userId: id,
          permission,
          grantedByUserId: actorUserId,
        })),
        skipDuplicates: true,
      });
    }

    if (dto.role === PlatformRole.SUPER_ADMIN) {
      const allPermissions = Object.values(PlatformPermission);
      await this.prisma.platformAdminPermission.deleteMany({ where: { userId: id } });
      await this.prisma.platformAdminPermission.createMany({
        data: allPermissions.map((permission) => ({
          userId: id,
          permission,
          grantedByUserId: actorUserId,
        })),
        skipDuplicates: true,
      });
    }

    return this.getAdmin(id);
  }

  async removeAdmin(id: string, actorUserId: string) {
    if (id === actorUserId) throw new ApiError(403, 'FORBIDDEN', 'You cannot remove your own admin access.');
    const existing = await this.prisma.user.findUnique({ where: { id }, select: { id: true, platformRole: true } });
    if (!existing || existing.platformRole === 'NONE') throw new ApiError(404, 'NOT_FOUND', 'Platform administrator not found.');
    if (existing.platformRole === PlatformRole.SUPER_ADMIN) {
      const superCount = await this.prisma.user.count({ where: { platformRole: PlatformRole.SUPER_ADMIN } });
      if (superCount <= 1) throw new ApiError(409, 'CONFLICT', 'Cannot remove the last super administrator.');
    }
    await this.prisma.platformAdminPermission.deleteMany({ where: { userId: id } });
    await this.prisma.user.update({ where: { id }, data: { platformRole: PlatformRole.NONE } });
    return { id, removed: true };
  }

  async listAuditLogs(opts: { page?: number; pageSize?: number }) {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const [total, items] = await Promise.all([
      this.prisma.platformAuditLog.count(),
      this.prisma.platformAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          ipAddress: true,
          createdAt: true,
          actor: { select: { id: true, email: true, name: true } },
        },
      }),
    ]);
    return { total, page, pageSize, logs: items };
  }
}