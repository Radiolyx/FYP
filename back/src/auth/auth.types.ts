import type { Request } from 'express';

export type AuthRole = 'admin' | 'radiologist';

export interface AuthTokenPayload {
  sub: number;
  email: string;
  role: AuthRole;
}

export interface AuthProfile extends AuthTokenPayload {
  fullName?: string;
}

export interface AuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  user: { id: number; email: string; role: AuthRole };
}

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
}
