import { UnauthorizedException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Admin } from './entities/admin.entity.js';
import { Radiologist } from '../radiologists/entities/radiologist.entity.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

describe('AuthService', () => {
  let module: TestingModule;
  const findOneBy = vi.fn();

  beforeEach(async () => {
    findOneBy.mockReset();
    module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(Admin), useValue: {} },
        {
          provide: getRepositoryToken(Radiologist),
          useValue: { findOneBy },
        },
        { provide: ConfigService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: PasswordService, useValue: {} },
      ],
    }).compile();
  });

  afterEach(async () => {
    await module.close();
  });

  it('includes the authenticated radiologist name in their profile', async () => {
    findOneBy.mockResolvedValue({
      fullName: 'Bilal Ahmed',
    });
    const service = module.get(AuthService);

    await expect(
      service.getProfile({
        sub: 12,
        email: 'bilal@radiolyx.com',
        role: 'radiologist',
      }),
    ).resolves.toEqual({
      sub: 12,
      email: 'bilal@radiolyx.com',
      role: 'radiologist',
      fullName: 'Bilal Ahmed',
    });
    expect(findOneBy).toHaveBeenCalledWith({
      id: 12,
      email: 'bilal@radiolyx.com',
    });
  });

  it('rejects a radiologist profile when the account no longer exists', async () => {
    findOneBy.mockResolvedValue(null);
    const service = module.get(AuthService);

    await expect(
      service.getProfile({
        sub: 12,
        email: 'bilal@radiolyx.com',
        role: 'radiologist',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
