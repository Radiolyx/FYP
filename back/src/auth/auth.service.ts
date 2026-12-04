import {
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { Radiologist } from '../radiologists/entities/radiologist.entity.js';
import { Admin } from './entities/admin.entity.js';
import type {
  AuthProfile,
  AuthSession,
  AuthTokenPayload,
} from './auth.types.js';
import { PasswordService } from './password.service.js';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    @InjectRepository(Admin)
    private readonly adminsRepository: Repository<Admin>,
    @InjectRepository(Radiologist)
    private readonly radiologistsRepository: Repository<Radiologist>,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly passwordService: PasswordService,
  ) {}

  async onModuleInit(): Promise<void> {
    const email = this.configService
      .getOrThrow<string>('ADMIN_EMAIL')
      .trim()
      .toLowerCase();
    const password = this.configService.getOrThrow<string>('ADMIN_PASSWORD');

    if (password.length < 12) {
      throw new Error('ADMIN_PASSWORD must contain at least 12 characters');
    }

    const adminCount = await this.adminsRepository.count();
    if (adminCount > 1) {
      throw new Error('The database must contain exactly one admin account');
    }

    const existingAdmin = await this.adminsRepository.findOneBy({ id: 1 });
    if (existingAdmin) {
      if (existingAdmin.email !== email) {
        throw new Error('ADMIN_EMAIL does not match the provisioned admin');
      }
      return;
    }
    if (adminCount !== 0) {
      throw new Error('The existing admin account must use the singleton ID');
    }

    const passwordHash = await this.passwordService.hash(password);
    await this.adminsRepository.save({ id: 1, email, passwordHash });
  }

  async signInAsAdmin(
    email: string,
    password: string,
  ): Promise<AuthSession> {
    const normalizedEmail = email.trim().toLowerCase();
    const admin = await this.adminsRepository
      .createQueryBuilder('admin')
      .addSelect('admin.passwordHash')
      .where('admin.id = :id AND admin.email = :email', {
        id: 1,
        email: normalizedEmail,
      })
      .getOne();

    if (
      !admin ||
      !(await this.passwordService.verify(password, admin.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.createSession({ sub: admin.id, email: admin.email, role: 'admin' });
  }

  async signInAsRadiologist(
    email: string,
    password: string,
  ): Promise<AuthSession> {
    const normalizedEmail = email.trim().toLowerCase();
    const radiologist = await this.radiologistsRepository
      .createQueryBuilder('radiologist')
      .addSelect('radiologist.passwordHash')
      .where('radiologist.email = :email', { email: normalizedEmail })
      .getOne();

    if (
      !radiologist?.passwordHash ||
      !(await this.passwordService.verify(password, radiologist.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.createSession({
      sub: radiologist.id,
      email: radiologist.email,
      role: 'radiologist',
    });
  }

  async getProfile(user: AuthTokenPayload): Promise<AuthProfile> {
    if (user.role === 'admin') {
      return user;
    }

    const radiologist = await this.radiologistsRepository.findOneBy({
      id: user.sub,
      email: user.email,
    });
    if (!radiologist) {
      throw new UnauthorizedException('Radiologist account not found');
    }

    return { ...user, fullName: radiologist.fullName };
  }

  private async createSession(
    payload: AuthTokenPayload,
  ): Promise<AuthSession> {
    return {
      accessToken: await this.jwtService.signAsync(payload),
      tokenType: 'Bearer',
      user: {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
      },
    };
  }
}
