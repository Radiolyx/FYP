import { PartialType } from '@nestjs/mapped-types';
import { CreateRadiologistDto } from './create-radiologist.dto.js';

export class UpdateRadiologistDto extends PartialType(CreateRadiologistDto) {}
