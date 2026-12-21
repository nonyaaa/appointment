import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/** 256-bit URL-safe random token. Used for refresh tokens, CSRF tokens and one-time tokens. */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Compares two lowercase hexadecimal digests in constant time. */
export function safeEqualHex(leftHex: string, rightHex: string): boolean {
  if (!/^[0-9a-f]+$/.test(leftHex) || !/^[0-9a-f]+$/.test(rightHex)) {
    return false;
  }
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function newUuid(): string {
  return randomUUID();
}
