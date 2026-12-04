import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import type { CreatePatientRecordDto } from './dto/create-patient-record.dto.js';
import { ImagingStudy, StudyType } from './entities/study.entity.js';
import { PatientRecord } from './entities/patient-record.entity.js';
import { XrayController } from './xray.controller.js';

const patientDetails: CreatePatientRecordDto = {
  medicalRecordNumber: 'MRN-12345678-1234-4234-8234-1234567890ab',
  name: 'Test Patient',
  dateOfBirth: '1980-04-12',
  sex: 'Female',
  examDate: '2026-12-02',
  referringClinician: 'Dr. Test',
  clinicalIndication: 'Persistent cough',
};

function createDataSourceMock() {
  const manager = {
    create: vi.fn(
      (_entity: unknown, values: Record<string, unknown>) => values,
    ),
    save: vi.fn(async (entity: Record<string, unknown>) =>
      'report' in entity ? { ...entity, id: 12 } : entity,
    ),
  };
  const transaction = vi.fn(
    async (callback: (manager: EntityManager) => Promise<unknown>) =>
      callback(manager as unknown as EntityManager),
  );
  return {
    dataSource: { transaction } as unknown as DataSource,
    manager,
    transaction,
  };
}

describe('XrayController', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('proxies an authorized image and returns the model report', async () => {
    const report = { findings: [], models_used: ['biovilt_cxr14'] };
    const { dataSource, manager, transaction } = createDataSourceMock();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(report), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new XrayController(dataSource);

    await expect(
      controller.createReport(
        { user: { sub: 1, email: 'doctor@example.com', role: 'radiologist' } },
        patientDetails,
        {
          buffer: Buffer.from('image bytes'),
          originalname: 'chest.png',
          mimetype: 'image/png',
        },
      ),
    ).resolves.toEqual({
      ...report,
      study_id: 12,
      study_type: StudyType.CHEST_XRAY,
      dataset: ['ChestX-ray14'],
      medical_record_number: patientDetails.medicalRecordNumber,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:5000/api/report',
      expect.objectContaining({
        method: 'POST',
        body: expect.any(FormData),
      }),
    );
    expect(transaction).toHaveBeenCalledOnce();
    expect(manager.create).toHaveBeenNthCalledWith(1, PatientRecord, {
      medicalRecordNumber: patientDetails.medicalRecordNumber,
      name: patientDetails.name,
      dateOfBirth: patientDetails.dateOfBirth,
      sex: patientDetails.sex,
      examDate: patientDetails.examDate,
      referringClinician: patientDetails.referringClinician,
      clinicalIndication: patientDetails.clinicalIndication,
    });
    expect(manager.create).toHaveBeenNthCalledWith(2, ImagingStudy, {
      radiologistId: 1,
      type: StudyType.CHEST_XRAY,
      dataset: ['ChestX-ray14'],
      modelsUsed: report.models_used,
      report,
      patient: expect.objectContaining({
        medicalRecordNumber: patientDetails.medicalRecordNumber,
      }),
    });
    expect(manager.save).toHaveBeenCalledTimes(2);
  });

  it('stores the datasets represented by the model ensemble', async () => {
    const report = {
      findings: [],
      models_used: [
        'biovilt_chexpert',
        'biovilt_cxr14',
        'medclip_padchest',
        'densenet121_padchest',
      ],
    };
    const { dataSource, manager } = createDataSourceMock();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(report), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const controller = new XrayController(dataSource);

    await controller.createReport(
      { user: { sub: 8, email: 'doctor@example.com', role: 'radiologist' } },
      patientDetails,
      {
        buffer: Buffer.from('image bytes'),
        originalname: 'chest.png',
        mimetype: 'image/png',
      },
    );

    expect(manager.create).toHaveBeenNthCalledWith(
      2,
      ImagingStudy,
      expect.objectContaining({
        radiologistId: 8,
        dataset: ['CheXpert', 'ChestX-ray14', 'PadChest'],
      }),
    );
  });

  it('rejects users without radiologist access', async () => {
    const controller = new XrayController({} as DataSource);

    await expect(
      controller.createReport(
        { user: { sub: 1, email: 'admin@example.com', role: 'admin' } },
        patientDetails,
        {
          buffer: Buffer.from('image bytes'),
          originalname: 'chest.png',
          mimetype: 'image/png',
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects formats that the model service cannot process', async () => {
    const controller = new XrayController({} as DataSource);

    await expect(
      controller.createReport(
        { user: { sub: 1, email: 'doctor@example.com', role: 'radiologist' } },
        patientDetails,
        {
          buffer: Buffer.from('image bytes'),
          originalname: 'study.dcm',
          mimetype: 'application/dicom',
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
