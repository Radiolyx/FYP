import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
}));

vi.mock('node:child_process', () => ({ spawn: spawnMock }));

import { XrayInferenceService } from './xray-inference.service.js';

describe('XrayInferenceService', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalPythonExecutable = process.env.XRAY_PYTHON_EXECUTABLE;
  let childProcess: EventEmitter & {
    kill: ReturnType<typeof vi.fn>;
    killed: boolean;
  };

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    process.env.XRAY_PYTHON_EXECUTABLE = 'python-test';
    childProcess = Object.assign(new EventEmitter(), {
      kill: vi.fn().mockReturnValue(true),
      killed: false,
    });
    spawnMock.mockReset().mockReturnValue(childProcess);
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalPythonExecutable === undefined) {
      delete process.env.XRAY_PYTHON_EXECUTABLE;
    } else {
      process.env.XRAY_PYTHON_EXECUTABLE = originalPythonExecutable;
    }
  });

  it('starts the inference app from the backend on module initialization', () => {
    const service = new XrayInferenceService();
    const scriptPath = fileURLToPath(
      new URL('../../radiolyx/app.py', import.meta.url),
    );

    service.onModuleInit();

    expect(spawnMock).toHaveBeenCalledWith(
      'python-test',
      [scriptPath],
      expect.objectContaining({
        cwd: fileURLToPath(new URL('../../radiolyx/', import.meta.url)),
        stdio: 'inherit',
      }),
    );
  });

  it('stops the child inference app when the backend shuts down', () => {
    const service = new XrayInferenceService();
    service.onModuleInit();

    service.onModuleDestroy();

    expect(childProcess.kill).toHaveBeenCalledOnce();
  });
});
