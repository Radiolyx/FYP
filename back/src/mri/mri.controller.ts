import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  MriInferenceService,
  type MriSliceSelection,
  type MriStudyUpload,
  type UploadedMriImage,
} from './mri-inference.service.js';

const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024;
const SEQUENCE_FIELDS = [
  { name: 'flair', maxCount: 1 },
  { name: 't1ce', maxCount: 1 },
  { name: 't2', maxCount: 1 },
];

@Controller('mri')
@UseGuards(JwtAuthGuard)
export class MriController {
  constructor(private readonly mriInference: MriInferenceService) {}

  @Get('status')
  getStatus(@Req() request: Pick<AuthenticatedRequest, 'user'>) {
    assertRadiologist(request);
    return this.mriInference.getStatus();
  }

  @Post('inspect')
  @UseInterceptors(
    FileFieldsInterceptor(SEQUENCE_FIELDS, {
      limits: { fileSize: MAX_UPLOAD_SIZE_BYTES, files: 3 },
    }),
  )
  inspect(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @UploadedFiles() files?: Record<string, UploadedMriImage[]>,
  ) {
    assertRadiologist(request);
    return this.mriInference.inspect(requireSequences(files));
  }

  @Post('slice')
  slice(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @Body() selection: MriSliceSelection,
  ) {
    assertRadiologist(request);
    return this.mriInference.getSlice(requireSliceSelection(selection));
  }

  @Post('predict')
  predict(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @Body() selection: MriSliceSelection,
  ) {
    assertRadiologist(request);
    return this.mriInference.predict(requireSliceSelection(selection));
  }

  @Post('report')
  createReport(
    @Req() request: Pick<AuthenticatedRequest, 'user'>,
    @Body() selection: MriSliceSelection,
  ) {
    assertRadiologist(request);
    return this.mriInference.createReport(requireSliceSelection(selection));
  }
}

function assertRadiologist(
  request: Pick<AuthenticatedRequest, 'user'>,
): void {
  if (request.user?.role !== 'radiologist') {
    throw new ForbiddenException('Radiologist access is required');
  }
}

function requireSequences(
  files?: Record<string, UploadedMriImage[]>,
): MriStudyUpload {
  const flair = files?.flair?.[0];
  const t1ce = files?.t1ce?.[0];
  const t2 = files?.t2?.[0];
  if (
    !isUploadedSequence(flair) ||
    !isUploadedSequence(t1ce) ||
    !isUploadedSequence(t2)
  ) {
    throw new BadRequestException(
      'Upload exactly one NIfTI volume for each sequence: FLAIR, T1ce, and T2.',
    );
  }
  return { flair, t1ce, t2 };
}

function isUploadedSequence(
  image?: UploadedMriImage,
): image is UploadedMriImage {
  return Boolean(image?.originalname && image.buffer.length > 0);
}

function requireSliceSelection(
  selection?: MriSliceSelection,
): MriSliceSelection {
  if (
    !selection ||
    typeof selection.study_id !== 'string' ||
    selection.study_id.length === 0 ||
    !Number.isInteger(selection.slice_index) ||
    selection.slice_index < 0
  ) {
    throw new BadRequestException(
      'A valid MRI study identifier and non-negative slice index are required.',
    );
  }
  return selection;
}
