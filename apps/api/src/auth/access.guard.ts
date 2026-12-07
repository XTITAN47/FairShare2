import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC } from '../common/current-user';
import { unauthorized } from '../common/errors';
import { TokenService } from './token.service';

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class AccessGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly tokens: TokenService
    ) {}

    canActivate(ctx: ExecutionContext): boolean {
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
        if (isPublic) return true;

        const req = ctx.switchToHttp().getRequest<Request & { user?: unknown }>();
        const header = req.headers.authorization;
        if (!header?.startsWith('Bearer ')) throw unauthorized('Please sign in');

        const payload = this.tokens.verifyAccess(header.slice(7));
        req.user = { id: payload.sub, sessionId: payload.sid };
        return true;
    }
}
