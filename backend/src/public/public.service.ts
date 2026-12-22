import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { AvailabilityService } from '../availability/availability.service.js';
import type { AvailabilityQueryDto, AvailabilityResponseDto } from '../availability/dto/availability.dto.js';

export interface PublicBusinessSummary {
  id: string;
  name: string;
  slug: string;
  categoryId: string | null;
  categoryName: string | null;
  timezone: string;
  isPublished: true;
  branches: Array<{ id: string; name: string; address: string | null }>;
  createdAt: string;
}

export interface PublicBranchSummary {
  id: string;
  businessId: string;
  name: string;
  address: string | null;
  timezone: string;
  isActive: boolean;
  openingHours: Array<{ id: string; dayOfWeek: number; opensAt: string; closesAt: string }>;
  holidays: Array<{ id: string; date: string; name: string | null }>;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBusinessDetail {
  business: PublicBusinessSummary;
  branches: PublicBranchSummary[];
}

@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
  ) {}

  async listBusinesses(filters: {
    categoryId?: string;
    categorySlug?: string;
    search?: string;
  }): Promise<{ businesses: PublicBusinessSummary[] }> {
    const where: any = { publishedAt: { not: null } };
    if (filters.categoryId) {
      where.categoryId = filters.categoryId;
    }
    if (filters.categorySlug) {
      where.category = { slug: filters.categorySlug };
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { category: { name: { contains: q, mode: 'insensitive' } } },
        { category: { slug: { contains: q, mode: 'insensitive' } } },
        { services: { some: { isActive: true, name: { contains: q, mode: 'insensitive' } } } },
        { services: { some: { isActive: true, description: { contains: q, mode: 'insensitive' } } } },
        {
          branches: {
            some: {
              isActive: true,
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { address: { contains: q, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }

    const rows = await this.prisma.business.findMany({
      where,
      include: {
        category: true,
        branches: {
          where: { isActive: true },
          select: { id: true, name: true, address: true },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ name: 'asc' }],
    });

    return { businesses: rows.map((row) => this.toBusiness(row)) };
  }

  async getBusiness(businessId: string): Promise<PublicBusinessDetail> {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, publishedAt: { not: null } },
      include: {
        category: true,
        branches: {
          where: { isActive: true },
          include: { openingHours: true, holidays: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }

    return {
      business: this.toBusiness(business),
      branches: business.branches.map((branch) => this.toBranch(branch)),
    };
  }

  async listBranches(businessId: string): Promise<{ branches: PublicBranchSummary[] }> {
    const detail = await this.getBusiness(businessId);
    return { branches: detail.branches };
  }

  async listBranchServices(
    businessId: string,
    branchId: string,
  ): Promise<{ services: Array<Record<string, unknown>> }> {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, publishedAt: { not: null } },
      select: { id: true },
    });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }

    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId, isActive: true },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }

    const services = await this.prisma.service.findMany({
      where: {
        businessId,
        isActive: true,
        branchAssignments: { some: { businessId, branchId } },
      },
      include: { branchAssignments: true },
      orderBy: { name: 'asc' },
    });

    return {
      services: services.map((service) => ({
        id: service.id,
        businessId: service.businessId,
        name: service.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
        priceAmount: service.priceAmount,
        currency: service.currency,
        isActive: service.isActive,
        branchIds: service.branchAssignments.map((assignment) => assignment.branchId),
        createdAt: service.createdAt.toISOString(),
        updatedAt: service.updatedAt.toISOString(),
      })),
    };
  }

  async getAvailability(
    businessId: string,
    query: AvailabilityQueryDto,
  ): Promise<AvailabilityResponseDto> {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, publishedAt: { not: null } },
      select: { id: true },
    });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }
    return this.availability.getAvailability(businessId, query);
  }

  private toBusiness(row: any): PublicBusinessSummary {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      categoryId: row.categoryId,
      categoryName: row.category?.name ?? null,
      timezone: row.timezone,
      isPublished: true,
      branches: (row.branches ?? []).map((b: any) => ({ id: b.id, name: b.name, address: b.address ?? null })),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toBranch(row: any): PublicBranchSummary {
    return {
      id: row.id,
      businessId: row.businessId,
      name: row.name,
      address: row.address,
      timezone: row.timezone,
      isActive: row.isActive,
      openingHours: row.openingHours.map((entry: any) => ({
        id: entry.id,
        dayOfWeek: entry.dayOfWeek,
        opensAt: entry.opensAt,
        closesAt: entry.closesAt,
      })),
      holidays: row.holidays.map((entry: any) => ({
        id: entry.id,
        date: entry.date instanceof Date ? entry.date.toISOString().slice(0, 10) : String(entry.date).slice(0, 10),
        name: entry.name,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
