import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  ForbiddenException,
  Post,
  Req,
  ServiceUnavailableException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { FileInterceptor } from '@nestjs/platform-express';
import { extname } from 'node:path';
import { DataSource, QueryFailedError } from 'typeorm';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ImagingStudy, StudyType } from './entities/study.entity.js';
import { PatientRecord } from './entities/patient-record.entity.js';
import { CreatePatientRecordDto } from './dto/create-patient-record.dto.js';

const MAX_IMAGE_SIZE_BYTES = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.bmp',
  '.tif',
  '.tiff',
]);
const DEFAULT_XRAY_SERVICE_URL = 'http://127.0.0.1:5000/api/report';

type UploadedXrayImage = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
};

@Controller('xray')
@UseGuards(JwtAuthGuard)
export class XrayController {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  @Post('report')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  async createReport(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @Body() patientDetails: CreatePatientRecordDto,
    @UploadedFile() image?: UploadedXrayImage,
  ): Promise<unknown> {
    if (request.user?.role !== 'radiologist') {
      throw new ForbiddenException('Radiologist access is required');
    }
    const radiologistId = request.user.sub;
    if (!image) {
      throw new BadRequestException('Choose an X-ray image to analyze');
    }
    if (!patientDetails) {
      throw new BadRequestException('Enter the patient details for this report');
    }
    if (!ALLOWED_EXTENSIONS.has(extname(image.originalname).toLowerCase())) {
      throw new BadRequestException(
        'Use a PNG, JPG, BMP, or TIFF image for X-ray analysis',
      );
    }
    if (patientDetails.dateOfBirth > patientDetails.examDate) {
      throw new BadRequestException(
        'Date of birth cannot be after the examination date',
      );
    }

    const formData = new FormData();
    formData.append(
      'image',
      new Blob([Uint8Array.from(image.buffer)], { type: image.mimetype }),
      image.originalname,
    );

    let response: Response;
    try {
      const serviceUrl =
        process.env.XRAY_SERVICE_URL ?? DEFAULT_XRAY_SERVICE_URL;
      response = await fetch(serviceUrl, {
        method: 'POST',
        body: formData,
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        'The X-ray analysis service is unavailable. Start the Radiolyx Python app and try again.',
        { cause: error },
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(
        'The X-ray analysis service could not process this image.',
      );
    }

    try {
      const report: unknown = await response.json();
      if (!isXrayReport(report)) {
        throw new BadGatewayException(
          'The X-ray analysis service returned an invalid report.',
        );
      }

      const dataset = datasetsForModels(report.models_used);
      const { study, patient } = await this.dataSource.transaction(
        async (manager) => {
          const patient = manager.create(PatientRecord, {
            medicalRecordNumber: patientDetails.medicalRecordNumber,
            name: patientDetails.name.trim(),
            dateOfBirth: patientDetails.dateOfBirth,
            sex: patientDetails.sex || null,
            examDate: patientDetails.examDate,
            referringClinician: patientDetails.referringClinician || null,
            clinicalIndication: patientDetails.clinicalIndication || null,
          });
          await manager.save(patient);

          const study = manager.create(ImagingStudy, {
            radiologistId,
            type: StudyType.CHEST_XRAY,
            dataset,
            modelsUsed: report.models_used,
            report,
            patient,
          });
          return { study: await manager.save(study), patient };
        },
      );
      return {
        ...report,
        study_id: study.id,
        study_type: study.type,
        dataset: study.dataset,
        medical_record_number: patient.medicalRecordNumber,
      };
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'This medical record number is already assigned. Generate the report again for a new number.',
          { cause: error },
        );
      }
      throw new BadGatewayException(
        'The X-ray analysis service returned an invalid response or the report could not be saved.',
        { cause: error },
      );
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = error.driverError as { code?: string };
  return driverError.code === '23505';
}

type XrayReportPayload = {
  models_used: string[];
  [key: string]: unknown;
};

function isXrayReport(value: unknown): value is XrayReportPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'models_used' in value &&
    Array.isArray(value.models_used) &&
    value.models_used.every((model) => typeof model === 'string')
  );
}

function datasetsForModels(models: string[]): string[] {
  const datasetByModel: Record<string, string> = {
    biovilt_chexpert: 'CheXpert',
    medclip_chexpert: 'CheXpert',
    biovilt_cxr14: 'ChestX-ray14',
    medclip_cxr14: 'ChestX-ray14',
    biovilt_padchest: 'PadChest',
    medclip_padchest: 'PadChest',
    densenet121_padchest: 'PadChest',
  };
  return [...new Set(models.map((model) => datasetByModel[model]).filter(Boolean))];
}
