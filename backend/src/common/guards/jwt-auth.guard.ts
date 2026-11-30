import {
  Injectable,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      const request = context.switchToHttp().getRequest();
      const authHeader = request.headers?.authorization;
      const cookieHeader = String(request.headers?.cookie || '');
      const hasAuthCookie = Boolean(request.cookies?.auth_token) || cookieHeader.includes('auth_token=');
      if (!authHeader && !hasAuthCookie) {
        return true;
      }
      try {
        return super.canActivate(context);
      } catch {
        return true;
      }
    }

    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return user || null;
    }

    if (err || !user) {
      this.logger.warn(`JwtAuthGuard rejection: ${info?.message || err?.message || 'No user in token'}`);
      throw err || new UnauthorizedException(info?.message ? `Invalid or expired token: ${info.message}` : 'Invalid or expired token');
    }
    return user;
  }
}
