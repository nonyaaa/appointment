import { execFileSync } from 'node:child_process';
import path from 'node:path';

function assertTestDatabaseUrl(url) {
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is required. Point it at an isolated PostgreSQL database whose name ends with _test.',
    );
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('TEST_DATABASE_URL must use the postgres or postgresql protocol.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!databaseName.endsWith('_test')) {
    throw new Error('Refusing to run tests: the database name in TEST_DATABASE_URL must end with "_test".');
  }
}

export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  assertTestDatabaseUrl(url);

  const prismaCli = path.resolve(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
}
