import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PasswordService } from '../auth/password.service.js';
import { CreateRadiologistDto } from './dto/create-radiologist.dto.js';
import { UpdateRadiologistDto } from './dto/update-radiologist.dto.js';
import { Radiologist } from './entities/radiologist.entity.js';

type RadiologistResponse = Pick<
  Radiologist,
  'id' | 'fullName' | 'email' | 'medicalLicenseId' | 'createdAt' | 'updatedAt'
>;

@Injectable()
export class RadiologistsService {
  constructor(
    @InjectRepository(Radiologist)
    private readonly radiologistsRepository: Repository<Radiologist>,
    private readonly passwordService: PasswordService,
  ) {}

  async create(
    createRadiologistDto: CreateRadiologistDto,
  ): Promise<RadiologistResponse> {
    const email = createRadiologistDto.email.trim().toLowerCase();
    const medicalLicenseId = createRadiologistDto.medicalLicenseId.trim();
    const duplicate = await this.radiologistsRepository.findOne({
      where: [{ email }, { medicalLicenseId }],
    });
    if (duplicate) {
      throw new ConflictException(
        'A radiologist with that email or license ID already exists',
      );
    }

    const { password, ...profile } = createRadiologistDto;
    const radiologist = this.radiologistsRepository.create({
      ...profile,
      email,
      medicalLicenseId,
      passwordHash: await this.passwordService.hash(password),
    });
    const savedRadiologist =
      await this.radiologistsRepository.save(radiologist);
    return this.toResponse(savedRadiologist);
  }

  async findAll(): Promise<RadiologistResponse[]> {
    const radiologists = await this.radiologistsRepository.find();
    return radiologists.map((radiologist) => this.toResponse(radiologist));
  }

  async findOne(id: number): Promise<RadiologistResponse> {
    const radiologist = await this.radiologistsRepository.findOneBy({ id });
    if (!radiologist) {
      throw new NotFoundException(`Radiologist ${id} not found`);
    }
    return this.toResponse(radiologist);
  }

  async update(
    id: number,
    updateRadiologistDto: UpdateRadiologistDto,
  ): Promise<RadiologistResponse> {
    const radiologist = await this.radiologistsRepository.findOneBy({ id });
    if (!radiologist) {
      throw new NotFoundException(`Radiologist ${id} not found`);
    }

    const { password, ...profile } = updateRadiologistDto;
    const updatedRadiologist = this.radiologistsRepository.merge(
      radiologist,
      profile,
    );
    if (password) {
      updatedRadiologist.passwordHash =
        await this.passwordService.hash(password);
    }

    const savedRadiologist =
      await this.radiologistsRepository.save(updatedRadiologist);
    return this.toResponse(savedRadiologist);
  }

  async remove(id: number): Promise<RadiologistResponse> {
    const radiologist = await this.radiologistsRepository.findOneBy({ id });
    if (!radiologist) {
      throw new NotFoundException(`Radiologist ${id} not found`);
    }
    await this.radiologistsRepository.remove(radiologist);
    return this.toResponse(radiologist);
  }

  private toResponse(radiologist: Radiologist): RadiologistResponse {
    return {
      id: radiologist.id,
      fullName: radiologist.fullName,
      email: radiologist.email,
      medicalLicenseId: radiologist.medicalLicenseId,
      createdAt: radiologist.createdAt,
      updatedAt: radiologist.updatedAt,
    };
  }
}
