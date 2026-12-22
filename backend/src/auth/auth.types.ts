export interface UserResponse {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export interface MessageResponse {
  message: string;
}

export interface SessionResult {
  accessToken: string;
  csrfToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface LoginResult extends SessionResult {
  user: UserResponse;
}

export type LogoutResult = 'revoked' | 'missing' | 'invalid_csrf';
