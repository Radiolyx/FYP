import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { XrayController } from './xray.controller.js';
import { XrayInferenceService } from './xray-inference.service.js';
import { ImagingStudy } from './entities/study.entity.js';
import { PatientRecord } from './entities/patient-record.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([ImagingStudy, PatientRecord])],
  controllers: [XrayController],
  providers: [XrayInferenceService],
})
export class XrayModule {}
