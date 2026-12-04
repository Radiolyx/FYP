import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../auth/guards/admin.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RadiologistsService } from './radiologists.service.js';
import { CreateRadiologistDto } from './dto/create-radiologist.dto.js';
import { UpdateRadiologistDto } from './dto/update-radiologist.dto.js';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('radiologists')
export class RadiologistsController {
  constructor(private readonly radiologistsService: RadiologistsService) {}

  @Post()
  create(@Body() createRadiologistDto: CreateRadiologistDto) {
    return this.radiologistsService.create(createRadiologistDto);
  }

  @Get()
  findAll() {
    return this.radiologistsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.radiologistsService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateRadiologistDto: UpdateRadiologistDto,
  ) {
    return this.radiologistsService.update(id, updateRadiologistDto);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.radiologistsService.remove(id);
  }
}
