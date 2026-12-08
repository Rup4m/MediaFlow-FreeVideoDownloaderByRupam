import { MemoryRepository } from './memory.repository';
import type { Repository } from './types';

export * from './types';
export { MemoryRepository } from './memory.repository';

/**
 * DATABASE_URL set → PostgreSQL via Prisma. Unset → in-memory (local dev only).
 * Prisma is loaded lazily so memory mode works even if the client wasn't generated.
 */
export function createRepository(databaseUrl: string | undefined): Repository {
  if (!databaseUrl) return new MemoryRepository();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaRepository } = require('./prisma.repository') as typeof import('./prisma.repository');
  return new PrismaRepository(databaseUrl);
}
