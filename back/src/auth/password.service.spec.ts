import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const passwordService = new PasswordService();

  it('stores a scrypt hash and verifies only the matching password', async () => {
    const password = 'Test-Radiologist-Password-42!';
    const passwordHash = await passwordService.hash(password);

    expect(passwordHash).not.toContain(password);
    expect(passwordHash.startsWith('scrypt$')).toBe(true);
    await expect(passwordService.verify(password, passwordHash)).resolves.toBe(
      true,
    );
    await expect(
      passwordService.verify('incorrect-password', passwordHash),
    ).resolves.toBe(false);
  });
});
