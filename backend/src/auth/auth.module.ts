import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { AuthController } from './auth.controller.js';
import { MeController } from './me.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import { OriginGuard } from '../common/guards/origin.guard.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';

@Module({
  imports: [MailModule],
  controllers: [AuthController, MeController],
  providers: [AuthService, PasswordService, TokenService, OriginGuard, RateLimitGuard],
  exports: [PasswordService],
})
export class AuthModule {}
