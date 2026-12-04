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
  new URL('../../radiolyx/ct_app.py', import.meta.url),
);
const SERVICE_DIRECTORY = fileURLToPath(
  new URL('../../radiolyx/', import.meta.url),
);

export type UploadedCtImage = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
};

@Injectable()
export class CtInferenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CtInferenceService.name);
  private readonly serviceUrl =
    process.env.CT_SERVICE_URL ??
    `http://127.0.0.1:${process.env.CT_SERVICE_PORT ?? '5002'}`;
  private pythonProcess?: ChildProcess;
  private shuttingDown = false;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;

    if (!existsSync(SCRIPT_PATH)) {
      throw new Error(`CT inference script not found: ${SCRIPT_PATH}`);
    }

    const pythonExecutable =
      process.env.CT_PYTHON_EXECUTABLE ??
      process.env.XRAY_PYTHON_EXECUTABLE ??
      'python';
    this.logger.log(`Starting CT inference service with ${pythonExecutable}`);
    this.pythonProcess = spawn(pythonExecutable, [SCRIPT_PATH], {
      cwd: SERVICE_DIRECTORY,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });

    this.pythonProcess.once('error', (error) => {
      this.logger.error(
        `Unable to start CT inference service: ${error.message}`,
        error.stack,
      );
      this.pythonProcess = undefined;
    });

    this.pythonProcess.once('exit', (code, signal) => {
      this.pythonProcess = undefined;
      if (!this.shuttingDown) {
        this.logger.error(
          `CT inference service exited unexpectedly (code=${code}, signal=${signal})`,
        );
      }
    });
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    if (!this.pythonProcess || this.pythonProcess.killed) return;
    this.pythonProcess.kill();
  }

  async getStatus(): Promise<unknown> {
    return this.request('/health');
  }

  async createReport(image: UploadedCtImage): Promise<unknown> {
    const body = new FormData();
    body.append(
      'image',
      new Blob([Uint8Array.from(image.buffer)], {
        type: image.mimetype || 'application/octet-stream',
      }),
      image.originalname,
    );
    return this.request('/api/report', { method: 'POST', body });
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
        'The CT analysis service is unavailable. Try again after it starts.',
        { cause: error },
      );
    }

    const responseText = await response.text();
    let result: unknown;
    try {
      result = JSON.parse(responseText);
    } catch (error) {
      throw new BadGatewayException(
        'The CT analysis service returned an invalid response.',
        { cause: error },
      );
    }

    if (!response.ok) {
      let message = 'The CT analysis service could not process this image.';
      if (
        typeof result === 'object' &&
        result !== null &&
        'error' in result &&
        typeof result.error === 'string'
      ) {
        message = result.error;
      }
      if (response.status === 503) {
        throw new ServiceUnavailableException(message);
      }
      throw new BadGatewayException(message);
    }
    return result;
  }
}
