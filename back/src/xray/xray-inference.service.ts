import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

const SCRIPT_PATH = fileURLToPath(
  new URL('../../radiolyx/app.py', import.meta.url),
);
const SERVICE_DIRECTORY = fileURLToPath(
  new URL('../../radiolyx/', import.meta.url),
);

@Injectable()
export class XrayInferenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(XrayInferenceService.name);
  private pythonProcess?: ChildProcess;
  private shuttingDown = false;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;

    if (!existsSync(SCRIPT_PATH)) {
      throw new Error(`X-ray inference script not found: ${SCRIPT_PATH}`);
    }

    const pythonExecutable =
      process.env.XRAY_PYTHON_EXECUTABLE ?? 'python';
    this.logger.log(`Starting X-ray inference service with ${pythonExecutable}`);
    this.pythonProcess = spawn(pythonExecutable, [SCRIPT_PATH], {
      cwd: SERVICE_DIRECTORY,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });

    this.pythonProcess.once('error', (error) => {
      this.logger.error(
        `Unable to start X-ray inference service: ${error.message}`,
        error.stack,
      );
      this.pythonProcess = undefined;
    });

    this.pythonProcess.once('exit', (code, signal) => {
      this.pythonProcess = undefined;
      if (!this.shuttingDown) {
        this.logger.error(
          `X-ray inference service exited unexpectedly (code=${code}, signal=${signal})`,
        );
      }
    });
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    if (!this.pythonProcess || this.pythonProcess.killed) return;

    this.logger.log('Stopping X-ray inference service');
    this.pythonProcess.kill();
  }
}
