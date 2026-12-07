import { Inject, Injectable } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { badRequest, unauthorized } from '../common/errors';
import { ENV, Env } from '../config/env';

export interface GoogleIdentity {
    sub: string;
    email: string;
    name: string;
    picture?: string;
}

/** Verifies Google ID tokens from the web button and the Android Credential Manager. */
@Injectable()
export class GoogleVerifier {
    private readonly client = new OAuth2Client();

    constructor(@Inject(ENV) private readonly env: Env) {}

    async verify(idToken: string): Promise<GoogleIdentity> {
        if (this.env.GOOGLE_CLIENT_IDS.length === 0) throw badRequest('GOOGLE_DISABLED', 'Google sign-in is not configured');
        let payload;
        try {
            const ticket = await this.client.verifyIdToken({ idToken, audience: this.env.GOOGLE_CLIENT_IDS });
            payload = ticket.getPayload();
        } catch {
            throw unauthorized('Google sign-in failed. Please try again.');
        }
        if (!payload?.sub || !payload.email || !payload.email_verified) throw unauthorized('Your Google account has no verified email');
        return { sub: payload.sub, email: payload.email.toLowerCase(), name: payload.name ?? payload.email.split('@')[0]!, picture: payload.picture };
    }
}
