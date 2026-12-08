import { PrismaClient } from '@prisma/client';

const rawDbUrl = (process.env.DATABASE_URL || '').trim();
if (rawDbUrl && process.env.NODE_ENV !== 'production') {
  const lower = rawDbUrl.toLowerCase();
  const isLocalHost =
    lower.includes('127.0.0.1') || lower.includes('localhost');
  const isRemoteManaged =
    lower.includes('supabase.co') ||
    lower.includes('supabase.com') ||
    lower.includes('neon.tech') ||
    lower.includes('pooler.');
  if (
    (!isLocalHost || isRemoteManaged) &&
    process.env.ALLOW_ONLINE_DB_IN_DEV !== '1'
  ) {
    throw new Error(
      '[USDFIRM_DB_GUARD] Blocked non-production connection to remote DATABASE_URL; use local usdfirm_dev or set ALLOW_ONLINE_DB_IN_DEV=1'
    );
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
