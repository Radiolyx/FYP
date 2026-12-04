import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreatePatientRecordDto } from './create-patient-record.dto.js';

const validPatient = {
  medicalRecordNumber: 'MRN-12345678-1234-4234-8234-1234567890ab',
  name: '  Test Patient  ',
  dateOfBirth: '1980-04-12',
  sex: 'Female',
  examDate: '2026-12-02',
};

describe('CreatePatientRecordDto', () => {
  it('accepts generated MRNs and date-only exam dates', async () => {
    const patient = plainToInstance(CreatePatientRecordDto, validPatient);

    await expect(validate(patient)).resolves.toHaveLength(0);
    expect(patient.name).toBe('Test Patient');
  });

  it('rejects malformed MRNs', async () => {
    const patient = plainToInstance(CreatePatientRecordDto, {
      ...validPatient,
      medicalRecordNumber: 'MRN-invalid',
    });

    const errors = await validate(patient);

    expect(errors.map((error) => error.property)).toContain(
      'medicalRecordNumber',
    );
  });
});
