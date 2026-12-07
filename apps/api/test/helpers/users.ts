import type { INestApplication } from '@nestjs/common';
import { TokenService } from '../../src/auth/token.service';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestUser {
    id: string;
    name: string;
    token: string;
    auth: { Authorization: string };
}

/** Creates a user row and an access token without going through the auth endpoints. */
export async function makeUser(app: INestApplication, name: string, extra: { email?: string; phone?: string } = {}): Promise<TestUser> {
    const prisma = app.get(PrismaService);
    const tokens = app.get(TokenService);
    const user = await prisma.user.create({
        data: {
            name,
            email: extra.email ?? `${name.toLowerCase()}@test.dev`,
            emailVerifiedAt: new Date(),
            phone: extra.phone ?? null,
            phoneVerifiedAt: extra.phone ? new Date() : null
        }
    });
    const session = await prisma.session.create({
        data: { userId: user.id, refreshTokenHash: `test-${user.id}`, expiresAt: new Date(Date.now() + 86_400_000) }
    });
    const { token } = tokens.signAccess(user.id, session.id);
    return { id: user.id, name, token, auth: { Authorization: `Bearer ${token}` } };
}
