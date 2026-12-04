import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import jwt from 'jsonwebtoken';
import type { AuthenticatedRequest, AuthTokenPayload } from '../auth.types.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const [scheme, bearerToken] = authorization?.split(' ') ?? [];
    const cookieToken = request.headers.cookie
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('radiolyx_session='))
      ?.slice('radiolyx_session='.length);
    const token = scheme === 'Bearer' ? bearerToken : cookieToken;

    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        throw new UnauthorizedException('Authentication is not configured');
      }

      const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
      if (typeof payload === 'string') {
        throw new UnauthorizedException('Invalid or expired token');
      }

      const sub = Number(payload.sub);
      const role = payload.role;
      if (
        !Number.isSafeInteger(sub) ||
        sub < 1 ||
        typeof payload.email !== 'string' ||
        (role !== 'admin' && role !== 'radiologist')
      ) {
        throw new UnauthorizedException('Invalid or expired token');
      }

      request.user = {
        sub,
        email: payload.email,
        role,
      } satisfies AuthTokenPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    return true;
  }
}
