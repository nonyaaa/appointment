import { Inject, Injectable } from '@nestjs/common';
import { argon2id, hash, verify, type HashOptions } from 'argon2';
import { APP_CONFIG, type AppConfig } from '../config/configuration.js';
import { generateOpaqueToken } from '../common/crypto/tokens.js';

@Injectable()
export class PasswordService {
  private readonly hashOptions: HashOptions;
  private dummyHash?: Promise<string>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.hashOptions = {
      type: argon2id,
      memoryCost: config.argon2.memoryCost,
      timeCost: config.argon2.timeCost,
      parallelism: config.argon2.parallelism,
    };
  }

  hash(password: string): Promise<string> {
    return hash(password, this.hashOptions);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Burns comparable CPU time when the account does not exist. */
  async verifyAgainstDummy(password: string): Promise<void> {
    this.dummyHash ??= hash(generateOpaqueToken(), this.hashOptions);
    const dummy = await this.dummyHash;
    await this.verify(dummy, password);
  }
}
