import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MriInferenceService } from './mri-inference.service.js';

describe('MriInferenceService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads MRI service readiness without enabling inference', async () => {
    const status = {
      modality: 'mri',
      inference_configured: false,
      class_labels: ['NCR_NET', 'Edema', 'Enhancing'],
      selected_inference_model: 'medclip_brats',
      training_specifications: ['BraTS NIfTI, FLAIR/T1ce/T2, 224x224'],
      input_specification_requirements: ['Exact MEAN and STD'],
      normalization_values_configured: false,
      missing_python_dependencies: [],
      validation_status: 'not_validated',
      additional_model_note: 'other models remain separate',
      reason: 'Exact training normalization values are unavailable.',
      models: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(status), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const service = new MriInferenceService();

    await expect(service.getStatus()).resolves.toEqual(status);
  });

  it('forwards the three sequence volumes to MRI inspection', async () => {
    const response = {
      study_id: 'study-1',
      slice_count: 155,
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(response), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const service = new MriInferenceService();
    const image = {
      buffer: Buffer.from('nifti'),
      originalname: 'sequence.nii.gz',
      mimetype: 'application/gzip',
    };

    await expect(
      service.inspect({ flair: image, t1ce: image, t2: image }),
    ).resolves.toEqual(response);
    const requestBody = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(requestBody.get('flair')).toBeInstanceOf(Blob);
    expect(requestBody.get('t1ce')).toBeInstanceOf(Blob);
    expect(requestBody.get('t2')).toBeInstanceOf(Blob);
  });

  it('surfaces the explicit disabled-inference response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: 'inference_not_configured',
            error: 'Training preprocessing is unavailable.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const service = new MriInferenceService();

    await expect(
      service.predict({ study_id: 'study-1', slice_index: 0 }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
