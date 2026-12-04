import { Module } from '@nestjs/common';
import { MriController } from './mri.controller.js';
import { MriInferenceService } from './mri-inference.service.js';

@Module({
  controllers: [MriController],
  providers: [MriInferenceService],
})
export class MriModule {}
