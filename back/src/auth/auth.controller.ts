import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from './auth.types.js';
import { SignInDto } from './dto/sign-in.dto.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('radiologist/sign-in')
  @UseGuards(ThrottlerGuard)
  async signInRadiologist(
    @Body() signInDto: SignInDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.signInAsRadiologist(
      signInDto.email,
      signInDto.password,
    );
    this.setSessionCookie(response, session.accessToken);
    return { user: session.user };
  }

  @Post('admin/sign-in')
  @UseGuards(ThrottlerGuard)
  async signInAdmin(
    @Body() signInDto: SignInDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.signInAsAdmin(
      signInDto.email,
      signInDto.password,
    );
    this.setSessionCookie(response, session.accessToken);
    return { user: session.user };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getProfile(@Req() request: AuthenticatedRequest) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.authService.getProfile(request.user);
  }

  @Post('sign-out')
  signOut(@Res({ passthrough: true }) response: Response) {
    response.clearCookie('radiolyx_session', this.cookieOptions());
    return { success: true };
  }

  private setSessionCookie(response: Response, token: string): void {
    response.cookie('radiolyx_session', token, {
      ...this.cookieOptions(),
      maxAge: 60 * 60 * 1000,
    });
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      path: '/',
    };
  }
}
