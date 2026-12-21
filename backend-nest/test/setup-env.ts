const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    'TEST_DATABASE_URL is required. Create an isolated PostgreSQL test database (name must end with _test) and export TEST_DATABASE_URL before running tests.',
  );
}

let databaseName = '';
try {
  databaseName = decodeURIComponent(new URL(testDatabaseUrl).pathname.replace(/^\//, ''));
} catch {
  throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL.');
}

if (!databaseName.endsWith('_test')) {
  throw new Error('Refusing to run tests: TEST_DATABASE_URL database name must end with "_test".');
}

// Tests always run against the isolated test database. Never against development data.
process.env.NODE_ENV = 'test';
process.env.PORT = '3001';
process.env.DATABASE_URL = testDatabaseUrl;
process.env.LOG_LEVEL = 'silent';
process.env.SWAGGER_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET = 'slotwise-test-only-access-secret-0123456789abcdef';
process.env.JWT_ACCESS_TTL_SECONDS = '900';
process.env.CORS_ORIGINS = 'http://localhost:4200';
process.env.COOKIE_SECURE = 'false';
process.env.CURRENT_ORIGIN = 'http://localhost:4200';
process.env.FRONTEND_URL = 'http://localhost:4200';
process.env.PASSWORD_RESET_TTL_MINUTES = '30';
process.env.EMAIL_VERIFICATION_TTL_HOURS = '24';
// Faster Argon2id parameters for test speed. Still Argon2id.
process.env.ARGON2_MEMORY_COST = '8192';
process.env.ARGON2_TIME_COST = '1';
process.env.ARGON2_PARALLELISM = '1';
process.env.RESEND_API_KEY = '';
process.env.MAIL_FROM = '';
