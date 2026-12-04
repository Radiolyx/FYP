import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { UploadedMriImage } from './mri-inference.service.js';
import { MriController } from './mri.controller.js';

const radiologistRequest = {
  user: { sub: 1, email: 'doctor@example.com', role: 'radiologist' },
};
const sequence: UploadedMriImage = {
  buffer: Buffer.from('nifti bytes'),
  originalname: 'sequence.nii.gz',
  mimetype: 'application/gzip',
};
const study = {
  flair: sequence,
  t1ce: sequence,
  t2: sequence,
};

describe('MriController', () => {
  it('returns the isolated MRI model status', async () => {
    const status = {
      modality: 'mri',
      inference_configured: false,
      class_labels: ['NCR_NET', 'Edema', 'Enhancing'],
      selected_inference_model: 'medclip_brats',
      training_specifications: [],
      input_specification_requirements: [],
      normalization_values_configured: false,
      missing_python_dependencies: [],
      validation_status: 'not_validated',
      additional_model_note: 'other checkpoints are not combined',
      reason: 'MRI input specification is missing.',
      models: [],
    };
    const inference = { getStatus: vi.fn().mockResolvedValue(status) };
    const controller = new MriController(inference as never);

    await expect(controller.getStatus(radiologistRequest)).resolves.toEqual(
      status,
    );
    expect(inference.getStatus).toHaveBeenCalledOnce();
  });

  it('requires radiologist role for MRI analysis', async () => {
    const controller = new MriController({} as never);

    expect(() =>
      controller.createReport(
        { user: { sub: 2, email: 'admin@example.com', role: 'admin' } },
        { study_id: 'study-1', slice_index: 0 },
      ),
    ).toThrow(ForbiddenException);
  });

  it('rejects missing MRI sequences before calling inference', async () => {
    const inference = { inspect: vi.fn() };
    const controller = new MriController(inference as never);

    expect(() =>
      controller.inspect(radiologistRequest, { flair: [sequence] }),
    ).toThrow(BadRequestException);
    expect(inference.inspect).not.toHaveBeenCalled();
  });

  it('forwards all three MRI sequences for validation', async () => {
    const inspection = { study_id: 'study-1', slice_count: 155 };
    const inference = {
      inspect: vi.fn().mockResolvedValue(inspection),
    };
    const controller = new MriController(inference as never);

    await expect(
      controller.inspect(radiologistRequest, {
        flair: [study.flair],
        t1ce: [study.t1ce],
        t2: [study.t2],
      }),
    ).resolves.toEqual(inspection);
    expect(inference.inspect).toHaveBeenCalledWith(study);
  });

  it('rejects invalid slice selections', () => {
    const inference = { predict: vi.fn() };
    const controller = new MriController(inference as never);

    expect(() =>
      controller.predict(radiologistRequest, {
        study_id: 'study-1',
        slice_index: -1,
      }),
    ).toThrow(BadRequestException);
    expect(inference.predict).not.toHaveBeenCalled();
  });
});
