export const APP_CONFIG = Symbol('APP_CONFIG');

export type NodeEnvironment = 'development' | 'test' | 'production';

export interface AppConfig {
  nodeEnv: NodeEnvironment;
  port: number;
  logLevel: string;
  databaseUrl: string;
  corsOrigins: string[];
  swaggerEnabled: boolean;
  frontendUrl: string;
  jwt: {
    accessSecret: string;
    accessTtlSeconds: number;
  };
  refreshToken: {
    ttlDays: number;
    cookieName: string;
    cookieSecure: boolean;
    cookieDomain?: string;
  };
  oneTimeTokens: {
    passwordResetTtlMinutes: number;
    emailVerificationTtlHours: number;
  };
  argon2: {
    memoryCost: number;
    timeCost: number;
    parallelism: number;
  };
  mail: {
    resendApiKey?: string;
    from?: string;
    devOutboxDir: string;
  };
}

const LOG_LEVELS = new Set(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']);

function readOptional(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function readRequired(env: NodeJS.ProcessEnv, name: string): string {
  const value = readOptional(env, name);
  if (!value) {
    throw new Error(`Environment variable ${name} is required.`);
  }
  return value;
}

function readInt(
  env: NodeJS.ProcessEnv,
  name: string,
  options: { defaultValue?: number; min: number; max: number },
): number {
  const raw = readOptional(env, name);
  if (raw === undefined) {
    if (options.defaultValue === undefined) {
      throw new Error(`Environment variable ${name} is required.`);
    }
    return options.defaultValue;
  }
  if (!/^-?\d+$/.test(raw)) {
    throw new Error(`Environment variable ${name} must be an integer.`);
  }
  const value = Number.parseInt(raw, 10);
  if (value < options.min || value > options.max) {
    throw new Error(`Environment variable ${name} must be between ${options.min} and ${options.max}.`);
  }
  return value;
}

function readBoolean(env: NodeJS.ProcessEnv, name: string, defaultValue: boolean): boolean {
  const raw = readOptional(env, name)?.toLowerCase();
  if (raw === undefined) {
    return defaultValue;
  }
  if (raw === 'true' || raw === '1') {
    return true;
  }
  if (raw === 'false' || raw === '0') {
    return false;
  }
  throw new Error(`Environment variable ${name} must be true or false.`);
}

function readNodeEnv(env: NodeJS.ProcessEnv): NodeEnvironment {
  const raw = readOptional(env, 'NODE_ENV') ?? 'development';
  if (raw === 'development' || raw === 'test' || raw === 'production') {
    return raw;
  }
  throw new Error('NODE_ENV must be one of: development, test, production.');
}

function readUrl(name: string, raw: string, allowedProtocols: string[]): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Environment variable ${name} must be a valid URL.`);
  }
  if (!allowedProtocols.includes(url.protocol)) {
    throw new Error(`Environment variable ${name} must use one of: ${allowedProtocols.join(', ')}.`);
  }
  return raw;
}

function readCorsOrigins(env: NodeJS.ProcessEnv, nodeEnv: NodeEnvironment): string[] {
  const raw = readOptional(env, 'CORS_ORIGINS');
  if (!raw) {
    if (nodeEnv === 'production') {
      throw new Error('Environment variable CORS_ORIGINS is required in production.');
    }
    return ['http://localhost:4200'];
  }
  const origins = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => {
      readUrl('CORS_ORIGINS', value, ['http:', 'https:']);
      return new URL(value).origin;
    });
  if (origins.length === 0) {
    throw new Error('Environment variable CORS_ORIGINS must contain at least one origin.');
  }
  return Array.from(new Set(origins));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = readNodeEnv(env);

  const databaseUrl = readRequired(env, 'DATABASE_URL');
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new Error('Environment variable DATABASE_URL must be a PostgreSQL connection string.');
  }

  const logLevel = (readOptional(env, 'LOG_LEVEL') ?? (nodeEnv === 'test' ? 'silent' : 'info')).toLowerCase();
  if (!LOG_LEVELS.has(logLevel)) {
    throw new Error(`LOG_LEVEL must be one of: ${Array.from(LOG_LEVELS).join(', ')}.`);
  }

  const accessSecret = readRequired(env, 'JWT_ACCESS_SECRET');
  if (accessSecret.length < 32) {
    throw new Error('Environment variable JWT_ACCESS_SECRET must be at least 32 characters long.');
  }

  const frontendUrlRaw = readOptional(env, 'FRONTEND_URL') ?? 'http://localhost:4200';
  readUrl('FRONTEND_URL', frontendUrlRaw, ['http:', 'https:']);
  const frontendUrl = new URL(frontendUrlRaw).origin;

  const resendApiKey = readOptional(env, 'RESEND_API_KEY');
  const mailFrom = readOptional(env, 'MAIL_FROM');
  if (resendApiKey && !mailFrom) {
    throw new Error('Environment variable MAIL_FROM is required when RESEND_API_KEY is set.');
  }

  return {
    nodeEnv,
    port: readInt(env, 'PORT', { defaultValue: 3001, min: 1, max: 65535 }),
    logLevel,
    databaseUrl,
    corsOrigins: readCorsOrigins(env, nodeEnv),
    swaggerEnabled: readBoolean(env, 'SWAGGER_ENABLED', nodeEnv !== 'production'),
    frontendUrl,
    jwt: {
      accessSecret,
      accessTtlSeconds: readInt(env, 'JWT_ACCESS_TTL_SECONDS', { defaultValue: 900, min: 60, max: 3600 }),
    },
    refreshToken: {
      ttlDays: readInt(env, 'REFRESH_TOKEN_TTL_DAYS', { defaultValue: 30, min: 1, max: 365 }),
      cookieName: 'slotwise_refresh',
      cookieSecure: readBoolean(env, 'COOKIE_SECURE', nodeEnv === 'production'),
      cookieDomain: readOptional(env, 'COOKIE_DOMAIN'),
    },
    oneTimeTokens: {
      passwordResetTtlMinutes: readInt(env, 'PASSWORD_RESET_TTL_MINUTES', { defaultValue: 30, min: 1, max: 1440 }),
      emailVerificationTtlHours: readInt(env, 'EMAIL_VERIFICATION_TTL_HOURS', { defaultValue: 24, min: 1, max: 720 }),
    },
    argon2: {
      memoryCost: readInt(env, 'ARGON2_MEMORY_COST', { defaultValue: 19456, min: 8192, max: 1048576 }),
      timeCost: readInt(env, 'ARGON2_TIME_COST', { defaultValue: 2, min: 1, max: 20 }),
      parallelism: readInt(env, 'ARGON2_PARALLELISM', { defaultValue: 1, min: 1, max: 16 }),
    },
    mail: {
      resendApiKey,
      from: mailFrom,
      devOutboxDir: 'var/dev-mail',
    },
  };
}
