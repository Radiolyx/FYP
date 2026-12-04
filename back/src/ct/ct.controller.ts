import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { extname } from 'node:path';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CtInferenceService,
  type UploadedCtImage,
} from './ct-inference.service.js';

const MAX_IMAGE_SIZE_BYTES = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.bmp',
  '.tif',
  '.tiff',
]);

@Controller('ct')
@UseGuards(JwtAuthGuard)
export class CtController {
  constructor(private readonly ctInference: CtInferenceService) {}

  @Get('status')
  getStatus(@Req() request: Pick<AuthenticatedRequest, 'user'>) {
    assertRadiologist(request);
    return this.ctInference.getStatus();
  }

  @Post('report')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  createReport(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @UploadedFile() image?: UploadedCtImage,
  ) {
    assertRadiologist(request);
    if (!image) {
      throw new BadRequestException('Choose a CT image to analyze');
    }
    if (!ALLOWED_EXTENSIONS.has(extname(image.originalname).toLowerCase())) {
      throw new BadRequestException(
        'Use a PNG, JPG, BMP, or TIFF CT image.',
      );
    }
    return this.ctInference.createReport(image);
  }
}

function assertRadiologist(
  request: Pick<AuthenticatedRequest, 'user'>,
): void {
  if (request.user?.role !== 'radiologist') {
    throw new ForbiddenException('Radiologist access is required');
  }
}
