import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RadiologistsService } from './radiologists.service.js';
import { RadiologistsController } from './radiologists.controller.js';
import { Radiologist } from './entities/radiologist.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Radiologist])],
  controllers: [RadiologistsController],
  providers: [RadiologistsService],
})
export class RadiologistsModule {}
