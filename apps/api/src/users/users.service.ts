import { Injectable } from '@nestjs/common';
import type { UpdateProfileInput } from '@fairshare/shared';
import { PrismaService } from '../prisma/prisma.service';

export const profileSelect = {
    id: true,
    name: true,
    email: true,
    emailVerifiedAt: true,
    phone: true,
    phoneVerifiedAt: true,
    avatarUrl: true,
    upiId: true,
    paymentQrUrl: true,
    defaultCurrency: true,
    role: true,
    googleId: true,
    passwordHash: true,
    createdAt: true
} as const;

@Injectable()
export class UsersService {
    constructor(private readonly prisma: PrismaService) {}

    async profile(userId: string) {
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: profileSelect });
        const { passwordHash, googleId, ...rest } = user;
        return { ...rest, hasPassword: !!passwordHash, hasGoogle: !!googleId };
    }

    async update(userId: string, input: UpdateProfileInput) {
        await this.prisma.$transaction(async (tx) => {
            await tx.user.update({
                where: { id: userId },
                data: {
                    ...(input.name ? { name: input.name } : {}),
                    ...(input.upiId !== undefined ? { upiId: input.upiId || null } : {}),
                    ...(input.defaultCurrency ? { defaultCurrency: input.defaultCurrency } : {})
                }
            });
            // Keep the cached display name on memberships in sync.
            if (input.name) {
                await tx.groupMember.updateMany({ where: { userId }, data: { displayName: input.name } });
            }
        });
        return this.profile(userId);
    }
}
