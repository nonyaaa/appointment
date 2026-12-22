import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { argon2id, hash } from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { BusinessRole, PlatformRole, PlatformPermission } from '../src/generated/prisma/enums.js';

const CATEGORIES = [
  { name: 'Beauty & Wellness', slug: 'beauty-wellness' },
  { name: 'Health & Medical', slug: 'health-medical' },
  { name: 'Fitness & Sports', slug: 'fitness-sports' },
  { name: 'Professional Services', slug: 'professional-services' },
  { name: 'Food & Hospitality', slug: 'food-hospitality' },
  { name: 'Education & Training', slug: 'education-training' },
  { name: 'Automotive', slug: 'automotive' },
  { name: 'Other', slug: 'other' },
];

function readArgon2Int(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function slugify(name: string): string {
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
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required. Copy .env.example to .env first.');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

  try {
    for (const category of CATEGORIES) {
      await prisma.category.upsert({
        where: { slug: category.slug },
        update: { name: category.name },
        create: category,
      });
    }
    console.log(`Seeded ${CATEGORIES.length} categories.`);

    // Platform administrator account (separate from business owners).
    const platformEmail = (process.env.SEED_PLATFORM_ADMIN_EMAIL?.trim().toLowerCase() || 'platform-admin@qfromhome.com');
    const platformPassword = process.env.SEED_PLATFORM_ADMIN_PASSWORD || 'platform-admin-123';
    if (platformPassword.length < 8) {
      throw new Error('SEED_PLATFORM_ADMIN_PASSWORD must be at least 8 characters long.');
    }
    const platformHash = await hash(platformPassword, {
      type: argon2id,
      memoryCost: readArgon2Int('ARGON2_MEMORY_COST', 19456),
      timeCost: readArgon2Int('ARGON2_TIME_COST', 2),
      parallelism: readArgon2Int('ARGON2_PARALLELISM', 1),
    });
    const platformAdmin = await prisma.user.upsert({
      where: { email: platformEmail },
      update: { platformRole: PlatformRole.SUPER_ADMIN },
      create: {
        email: platformEmail,
        passwordHash: platformHash,
        name: 'Platform Administrator',
        emailVerifiedAt: new Date(),
        platformRole: PlatformRole.SUPER_ADMIN,
      },
    });
    for (const permission of Object.values(PlatformPermission)) {
      await prisma.platformAdminPermission.upsert({
        where: { userId_permission: { userId: platformAdmin.id, permission } },
        update: {},
        create: { userId: platformAdmin.id, permission },
      });
    }
    console.log(`Platform admin ready: ${platformEmail} (password not printed).`);

    const ownerEmail = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
    const ownerPassword = process.env.SEED_OWNER_PASSWORD;
    if (!ownerEmail || !ownerPassword) {
      console.log('SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD are not set. Skipped the demo owner account.');
      return;
    }
    if (ownerPassword.length < 8) {
      throw new Error('SEED_OWNER_PASSWORD must be at least 10 characters long.');
    }

    const passwordHash = await hash(ownerPassword, {
      type: argon2id,
      memoryCost: readArgon2Int('ARGON2_MEMORY_COST', 19456),
      timeCost: readArgon2Int('ARGON2_TIME_COST', 2),
      parallelism: readArgon2Int('ARGON2_PARALLELISM', 1),
    });

    const ownerName = process.env.SEED_OWNER_NAME?.trim() || 'Demo Owner';
    const owner = await prisma.user.upsert({
      where: { email: ownerEmail },
      update: {},
      create: {
        email: ownerEmail,
        passwordHash,
        name: ownerName.slice(0, 120),
        emailVerifiedAt: new Date(),
      },
    });

    const businessName = (process.env.SEED_OWNER_BUSINESS_NAME?.trim() || 'Demo Business').slice(0, 120);
    const existing = await prisma.businessMember.findFirst({
      where: {
        userId: owner.id,
        role: BusinessRole.OWNER,
        business: { name: businessName },
      },
      include: { business: true },
    });

    if (!existing) {
      await prisma.$transaction(async (tx) => {
        const business = await tx.business.create({
          data: {
            name: businessName,
            slug: slugify(businessName),
            createdByUserId: owner.id,
          },
        });
        await tx.businessMember.create({
          data: { businessId: business.id, userId: owner.id, role: BusinessRole.OWNER },
        });
        await tx.auditLog.create({
          data: {
            businessId: business.id,
            actorUserId: owner.id,
            action: 'business.created',
            entityType: 'business',
            entityId: business.id,
            metadata: { source: 'seed' },
          },
        });
      });
      console.log(`Created demo business "${businessName}".`);
    } else {
      console.log(`Demo business "${businessName}" already exists.`);
    }

    console.log(`Demo owner ready: ${ownerEmail} (password not printed).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
