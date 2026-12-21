import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../config/configuration.js';
import { ApiError } from '../errors/api-error.js';
import type { RequestWithContext } from '../http/request-context.js';

export const RATE_LIMIT_KEY = 'rateLimit';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

/** Applies a fixed-window rate limit to a route. */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Small in-process fixed-window limiter for sensitive auth routes.
 * Sufficient for a single API instance. Replace the Map with a shared store
 * (PostgreSQL counters or Redis) before running multiple instances.
 * Disabled in the automated test environment.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxBuckets = 10_000;

  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.config.nodeEnv === 'test') {
      return true;
    }

    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const response = context.switchToHttp().getResponse<Response>();
    const routePath = typeof request.route?.path === 'string' ? request.route.path : request.path;
    const key = `${request.ip ?? 'unknown'}|${request.method}|${routePath}`;
    const now = Date.now();

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;

    if (bucket.count > options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      response.setHeader('Retry-After', String(retryAfterSeconds));
      throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
    }

    if (this.buckets.size > this.maxBuckets) {
      for (const [bucketKey, entry] of this.buckets) {
        if (entry.resetAt <= now) {
          this.buckets.delete(bucketKey);
        }
      }
    }

    return true;
  }
}
