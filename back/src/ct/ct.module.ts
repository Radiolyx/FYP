import { Module } from '@nestjs/common';
import { CtController } from './ct.controller.js';
import { CtInferenceService } from './ct-inference.service.js';

@Module({
  controllers: [CtController],
  providers: [CtInferenceService],
})
export class CtModule {}
