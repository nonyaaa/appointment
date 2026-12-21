import { randomInt } from 'node:crypto';

// Crockford-style alphabet without ambiguous characters (no I, L, O, U).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Human-readable booking reference, for example APT-7K3M-9QX2. */
export function generateBookingReference(): string {
  let body = '';
  for (let index = 0; index < 8; index += 1) {
    body += ALPHABET[randomInt(ALPHABET.length)];
  }
  return `APT-${body.slice(0, 4)}-${body.slice(4, 8)}`;
}
