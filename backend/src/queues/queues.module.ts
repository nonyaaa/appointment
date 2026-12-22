import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { QueuesService } from './queues.service.js';
import { QueuesController } from './queues.controller.js';
import { QueueMeController } from './queue-me.controller.js';

@Module({
  providers: [QueuesService, PrismaService, AuditService],
  controllers: [QueuesController, QueueMeController],
  exports: [QueuesService],
})
export class QueuesModule {}
