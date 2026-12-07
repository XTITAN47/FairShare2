import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { AppError, badRequest } from '../common/errors';
import { ENV, Env } from '../config/env';
import { SmsSender } from '../messaging/messaging';
import { PrismaService } from '../prisma/prisma.service';

const CODE_TTL_MS = 10 * 60_000;
const RESEND_AFTER_MS = 30_000;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly sms: SmsSender,
        @Inject(ENV) private readonly env: Env
    ) {}

    private hash(phone: string, code: string) {
        return createHmac('sha256', this.env.JWT_REFRESH_SECRET).update(`${phone}:${code}`).digest('base64url');
    }

    async send(phone: string) {
        const now = Date.now();
        const recent = await this.prisma.otpCode.findMany({
            where: { phone, createdAt: { gt: new Date(now - 3_600_000) } },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true }
        });
        const last = recent[0];
        if (last && now - last.createdAt.getTime() < RESEND_AFTER_MS) {
            const retryAfter = Math.ceil((RESEND_AFTER_MS - (now - last.createdAt.getTime())) / 1000);
            throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_COOLDOWN', `Please wait ${retryAfter}s before asking for another code`, { retryAfter });
        }
        if (recent.length >= MAX_PER_HOUR) {
            throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_LIMIT', 'Too many codes requested. Try again in an hour.');
        }

        const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
        await this.prisma.$transaction([
            // A new code replaces any earlier one.
            this.prisma.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date() } }),
            this.prisma.otpCode.create({ data: { phone, codeHash: this.hash(phone, code), expiresAt: new Date(now + CODE_TTL_MS) } })
        ]);
        await this.sms.sendOtp(phone, code);
        return { expiresIn: CODE_TTL_MS / 1000, resendAfter: RESEND_AFTER_MS / 1000 };
    }

    /** Checks the code. `consume: false` lets the caller ask for more details before using it up. */
    async check(phone: string, code: string, consume: boolean): Promise<void> {
        const otp = await this.prisma.otpCode.findFirst({
            where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' }
        });
        if (!otp) throw badRequest('OTP_EXPIRED', 'This code has expired. Request a new one.');
        if (otp.attempts >= MAX_ATTEMPTS) throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_ATTEMPTS', 'Too many wrong codes. Request a new one.');

        const expected = Buffer.from(otp.codeHash);
        const given = Buffer.from(this.hash(phone, code));
        if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
            await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
            throw badRequest('OTP_INVALID', 'That code is not right');
        }
        if (consume) {
            const used = await this.prisma.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
            if (used.count === 0) throw badRequest('OTP_EXPIRED', 'This code has already been used');
        }
    }
}
