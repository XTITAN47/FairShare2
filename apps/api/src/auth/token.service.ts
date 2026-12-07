import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ENV, Env } from '../config/env';
import { unauthorized } from '../common/errors';

export interface AccessPayload {
    sub: string;
    sid: string;
}

@Injectable()
export class TokenService {
    constructor(
        private readonly jwt: JwtService,
        @Inject(ENV) private readonly env: Env
    ) {}

    signAccess(userId: string, sessionId: string): { token: string; expiresIn: number } {
        const expiresIn = this.env.ACCESS_TOKEN_TTL_SECONDS;
        const token = this.jwt.sign({ sub: userId, sid: sessionId } satisfies AccessPayload, {
            secret: this.env.JWT_ACCESS_SECRET,
            expiresIn,
            algorithm: 'HS256'
        });
        return { token, expiresIn };
    }

    verifyAccess(token: string): AccessPayload {
        try {
            const payload = this.jwt.verify<AccessPayload>(token, {
                secret: this.env.JWT_ACCESS_SECRET,
                algorithms: ['HS256']
            });
            if (!payload.sub || !payload.sid) throw new Error('bad payload');
            return payload;
        } catch {
            throw unauthorized('Your session has expired. Please sign in again.');
        }
    }
}
