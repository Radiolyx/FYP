import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BadGatewayException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';

const SCRIPT_PATH = fileURLToPath(
  new URL('../../radiolyx/mri_app.py', import.meta.url),
);
const SERVICE_DIRECTORY = fileURLToPath(
  new URL('../../radiolyx/', import.meta.url),
);

export type UploadedMriImage = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
};

export type MriStudyUpload = {
  flair: UploadedMriImage;
  t1ce: UploadedMriImage;
  t2: UploadedMriImage;
};

export type MriSliceSelection = {
  study_id: string;
  slice_index: number;
};

export type MriServiceStatus = {
  modality: 'mri';
  inference_configured: boolean;
  class_labels: string[];
  selected_inference_model: string;
  training_specifications: string[];
  input_specification_requirements: string[];
  normalization_values_configured: boolean;
  missing_python_dependencies: string[];
  validation_status: string;
  additional_model_note: string;
  reason: string;
  models: Array<{
    name: string;
    architecture: string;
    checkpoint: string;
    checkpoint_available: boolean;
    labels: string[];
  }>;
};

@Injectable()
export class MriInferenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MriInferenceService.name);
  private readonly serviceUrl =
    process.env.MRI_SERVICE_URL ??
    `http://127.0.0.1:${process.env.MRI_SERVICE_PORT ?? '5001'}`;
  private pythonProcess?: ChildProcess;
  private shuttingDown = false;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;

    if (!existsSync(SCRIPT_PATH)) {
      throw new Error(`MRI inference script not found: ${SCRIPT_PATH}`);
    }

    const pythonExecutable =
      process.env.MRI_PYTHON_EXECUTABLE ??
      process.env.XRAY_PYTHON_EXECUTABLE ??
      'python';
    this.logger.log(`Starting MRI inference service with ${pythonExecutable}`);
    this.pythonProcess = spawn(pythonExecutable, [SCRIPT_PATH], {
      cwd: SERVICE_DIRECTORY,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });

    this.pythonProcess.once('error', (error) => {
      this.logger.error(
        `Unable to start MRI inference service: ${error.message}`,
        error.stack,
      );
      this.pythonProcess = undefined;
    });

    this.pythonProcess.once('exit', (code, signal) => {
      this.pythonProcess = undefined;
      if (!this.shuttingDown) {
        this.logger.error(
          `MRI inference service exited unexpectedly (code=${code}, signal=${signal})`,
        );
      }
    });
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    if (!this.pythonProcess || this.pythonProcess.killed) return;

    this.logger.log('Stopping MRI inference service');
    this.pythonProcess.kill();
  }

  async getStatus(): Promise<MriServiceStatus> {
    const status = await this.request('/health');
    if (!isMriServiceStatus(status)) {
      throw new BadGatewayException(
        'The MRI service returned an invalid status response.',
      );
    }
    return status;
  }

  inspect(study: MriStudyUpload): Promise<unknown> {
    const body = new FormData();
    for (const sequence of ['flair', 't1ce', 't2'] as const) {
      const image = study[sequence];
      body.append(
        sequence,
        new Blob([Uint8Array.from(image.buffer)], {
          type: image.mimetype || 'application/octet-stream',
        }),
        image.originalname,
      );
    }
    return this.request('/api/inspect', { method: 'POST', body });
  }

  getSlice(selection: MriSliceSelection): Promise<unknown> {
    return this.postJson('/api/slice', selection);
  }

  predict(selection: MriSliceSelection): Promise<unknown> {
    return this.postJson('/api/predict', selection);
  }

  createReport(selection: MriSliceSelection): Promise<unknown> {
    return this.postJson('/api/report', selection);
  }

  private postJson(
    endpoint: string,
    selection: MriSliceSelection,
  ): Promise<unknown> {
    return this.request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
  }

  private async request(
    endpoint: string,
    init?: RequestInit,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.serviceUrl}${endpoint}`, init);
    } catch (error) {
      throw new ServiceUnavailableException(
        'The MRI analysis service is unavailable. Try again after it starts.',
        { cause: error },
      );
    }

    const responseText = await response.text();
    let result: unknown;
    try {
      result = JSON.parse(responseText);
    } catch (error) {
      throw new BadGatewayException(
        'The MRI analysis service returned an invalid response.',
        { cause: error },
      );
    }

    if (!response.ok) {
      const message = getResponseError(result);
      if (response.status === 503) {
        throw new ServiceUnavailableException(message);
      }
      throw new BadGatewayException(message);
    }
    return result;
  }
}

function isMriServiceStatus(value: unknown): value is MriServiceStatus {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'modality' in value &&
    value.modality === 'mri' &&
    'inference_configured' in value &&
    typeof value.inference_configured === 'boolean' &&
    'class_labels' in value &&
    Array.isArray(value.class_labels) &&
    value.class_labels.every((label) => typeof label === 'string') &&
    'selected_inference_model' in value &&
    typeof value.selected_inference_model === 'string' &&
    'training_specifications' in value &&
    Array.isArray(value.training_specifications) &&
    value.training_specifications.every(
      (specification) => typeof specification === 'string',
    ) &&
    'input_specification_requirements' in value &&
    Array.isArray(value.input_specification_requirements) &&
    value.input_specification_requirements.every(
      (requirement) => typeof requirement === 'string',
    ) &&
    'normalization_values_configured' in value &&
    typeof value.normalization_values_configured === 'boolean' &&
    'missing_python_dependencies' in value &&
    Array.isArray(value.missing_python_dependencies) &&
    value.missing_python_dependencies.every(
      (dependency) => typeof dependency === 'string',
    ) &&
    'validation_status' in value &&
    typeof value.validation_status === 'string' &&
    'additional_model_note' in value &&
    typeof value.additional_model_note === 'string' &&
    'reason' in value &&
    typeof value.reason === 'string' &&
    'models' in value &&
    Array.isArray(value.models)
  );
}

function getResponseError(value: unknown): string {
  if (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  ) {
    return value.error;
  }
  return 'The MRI analysis service could not process this upload.';
}
