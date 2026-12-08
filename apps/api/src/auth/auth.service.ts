import { HttpStatus, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { ChangePasswordInput, LoginInput, PhoneOtpVerifyInput, RegisterInput } from '@fairshare/shared';
import * as argon2 from 'argon2';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { AppError, badRequest, conflict, unauthorized } from '../common/errors';
import { ENV, Env } from '../config/env';
import { EmailSender } from '../messaging/messaging';
import { PrismaService } from '../prisma/prisma.service';
import { GoogleVerifier } from './google.verifier';
import { OtpService } from './otp.service';
import { ClientMeta, SessionService } from './session.service';

const RESET_TTL_MS = 30 * 60_000;
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const sha256 = (v: string) => createHash('sha256').update(v).digest('base64url');

@Injectable()
export class AuthService implements OnModuleInit {
    /** Verified against when the email is unknown, so both paths take the same time. */
    private dummyHash = '';

    constructor(
        private readonly prisma: PrismaService,
        private readonly sessions: SessionService,
        private readonly otp: OtpService,
        private readonly google: GoogleVerifier,
        private readonly email: EmailSender,
        private readonly jwt: JwtService,
        @Inject(ENV) private readonly env: Env
    ) {}

    async onModuleInit() {
        this.dummyHash = await argon2.hash(randomBytes(16).toString('hex'), HASH_OPTIONS);
    }

    private hashPassword(password: string) {
        return argon2.hash(password, HASH_OPTIONS);
    }

    /** Accounts imported from v1 still carry bcrypt hashes until their next sign-in. */
    private verifyPassword(hash: string, password: string) {
        if (isBcrypt(hash)) return bcrypt.compare(password, hash).catch(() => false);
        return argon2.verify(hash, password).catch(() => false);
    }

    // ---- email + password ----

    async register(input: RegisterInput, meta: ClientMeta) {
        const taken = await this.prisma.user.findFirst({
            where: { OR: [{ email: input.email }, ...(input.phone ? [{ phone: input.phone }] : [])] },
            select: { email: true }
        });
        if (taken?.email === input.email) throw conflict('EMAIL_TAKEN', 'An account with this email already exists. Try signing in.');
        if (taken) throw conflict('PHONE_TAKEN', 'This phone number is already linked to another account');

        const user = await this.prisma.user.create({
            data: { name: input.name, email: input.email, phone: input.phone ?? null, passwordHash: await this.hashPassword(input.password) }
        });
        await this.sendVerificationEmail(user.id).catch(() => undefined);
        return { ...(await this.sessions.start(user.id, meta)), isNewUser: true };
    }

    /**
     * Failed password attempts per account, whatever IP they come from: IP limits alone can be
     * dodged by rotating addresses. In memory, so per API instance (enough while there is one).
     */
    private readonly failures = new Map<string, { count: number; until: number }>();
    private static readonly MAX_FAILURES = 10;
    private static readonly FAILURE_WINDOW_MS = 15 * 60_000;

    private checkFailures(email: string) {
        const f = this.failures.get(email);
        if (f && f.until > Date.now() && f.count >= AuthService.MAX_FAILURES) {
            throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords for this account. Try again in 15 minutes or reset your password.');
        }
    }

    private recordFailure(email: string) {
        const now = Date.now();
        const f = this.failures.get(email);
        if (!f || f.until <= now) this.failures.set(email, { count: 1, until: now + AuthService.FAILURE_WINDOW_MS });
        else f.count++;
        if (this.failures.size > 50_000) {
            for (const [k, v] of this.failures) if (v.until <= now) this.failures.delete(k);
        }
    }

    async login(input: LoginInput, meta: ClientMeta) {
        this.checkFailures(input.email);
        const user = await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true, passwordHash: true } });
        const ok = await this.verifyPassword(user?.passwordHash ?? this.dummyHash, input.password);
        if (!user || !user.passwordHash || !ok) {
            this.recordFailure(input.email);
            throw unauthorized(user && !user.passwordHash ? 'This account uses Google or phone sign-in' : 'Wrong email or password');
        }
        if (isBcrypt(user.passwordHash) || argon2.needsRehash(user.passwordHash, HASH_OPTIONS)) {
            await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await this.hashPassword(input.password) } });
        }
        this.failures.delete(input.email);
        return this.sessions.start(user.id, meta);
    }

    // ---- Google ----

    async loginWithGoogle(idToken: string, meta: ClientMeta) {
        const g = await this.google.verify(idToken);
        let user = await this.prisma.user.findUnique({ where: { googleId: g.sub }, select: { id: true } });
        let isNewUser = false;

        if (!user) {
            const byEmail = await this.prisma.user.findUnique({ where: { email: g.email }, select: { id: true, emailVerifiedAt: true } });
            if (byEmail) {
                // Google proves the email. If it was never verified, whoever registered it
                // may not own it: drop their password and sessions before linking.
                const unverified = !byEmail.emailVerifiedAt;
                await this.prisma.user.update({
                    where: { id: byEmail.id },
                    data: { googleId: g.sub, emailVerifiedAt: new Date(), ...(unverified ? { passwordHash: null } : {}) }
                });
                if (unverified) await this.sessions.endAll(byEmail.id);
                user = byEmail;
            } else {
                user = await this.prisma.user.create({
                    data: { name: g.name, email: g.email, emailVerifiedAt: new Date(), googleId: g.sub, avatarUrl: g.picture },
                    select: { id: true }
                });
                isNewUser = true;
            }
        }
        return { ...(await this.sessions.start(user.id, meta)), isNewUser };
    }

    // ---- phone OTP ----

    requestOtp(phone: string) {
        return this.otp.send(phone);
    }

    async verifyOtp(input: PhoneOtpVerifyInput, meta: ClientMeta) {
        const existing = await this.prisma.user.findUnique({ where: { phone: input.phone }, select: { id: true, phoneVerifiedAt: true } });
        const owner = existing?.phoneVerifiedAt ? existing : null;

        if (!owner && !input.name) {
            // Valid code but no account yet: keep the code so the app can ask for a name.
            await this.otp.check(input.phone, input.code, false);
            throw badRequest('NAME_REQUIRED', 'Tell us your name to finish creating your account');
        }
        await this.otp.check(input.phone, input.code, true);

        if (owner) {
            return { ...(await this.sessions.start(owner.id, meta)), isNewUser: false };
        }
        const user = await this.prisma.$transaction(async (tx) => {
            // Someone typed this number at sign-up without proving it; the person who has the phone wins.
            if (existing) await tx.user.update({ where: { id: existing.id }, data: { phone: null } });
            return tx.user.create({ data: { name: input.name!, phone: input.phone, phoneVerifiedAt: new Date() }, select: { id: true } });
        });
        return { ...(await this.sessions.start(user.id, meta)), isNewUser: true };
    }

    /** Adds or confirms a phone number on the signed-in account. */
    async verifyPhoneForUser(userId: string, phone: string, code: string) {
        const other = await this.prisma.user.findUnique({ where: { phone }, select: { id: true, phoneVerifiedAt: true } });
        if (other && other.id !== userId && other.phoneVerifiedAt) throw conflict('PHONE_TAKEN', 'This phone number is already linked to another account');
        await this.otp.check(phone, code, true);
        await this.prisma.$transaction(async (tx) => {
            if (other && other.id !== userId) await tx.user.update({ where: { id: other.id }, data: { phone: null } });
            await tx.user.update({ where: { id: userId }, data: { phone, phoneVerifiedAt: new Date() } });
        });
    }

    // ---- email verification ----

    private emailSecret() {
        return `${this.env.JWT_REFRESH_SECRET}:verify-email`;
    }

    async sendVerificationEmail(userId: string) {
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerifiedAt: true, name: true } });
        if (!user.email) throw badRequest('NO_EMAIL', 'Add an email address first');
        if (user.emailVerifiedAt) return { sent: false };
        const token = this.jwt.sign({ sub: userId, email: user.email }, { secret: this.emailSecret(), expiresIn: '2d', algorithm: 'HS256' });
        const link = `${this.env.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
        await this.email.send({
            to: user.email,
            subject: 'Confirm your email for FairShare',
            text: `Hi ${user.name},\n\nConfirm your email so friends can invite you by it:\n${link}\n\nThe link works for 2 days.`,
            html: `<p>Hi ${escapeHtml(user.name)},</p><p>Confirm your email so friends can invite you by it:</p><p><a href="${link}">Confirm email</a></p><p>The link works for 2 days.</p>`
        });
        return { sent: true };
    }

    async verifyEmail(token: string) {
        let payload: { sub: string; email: string };
        try {
            payload = this.jwt.verify(token, { secret: this.emailSecret(), algorithms: ['HS256'] });
        } catch {
            throw badRequest('LINK_EXPIRED', 'This link has expired. Ask for a new one from your profile.');
        }
        // The email in the token must still be the account's email.
        const res = await this.prisma.user.updateMany({ where: { id: payload.sub, email: payload.email }, data: { emailVerifiedAt: new Date() } });
        if (res.count === 0) throw badRequest('LINK_EXPIRED', 'This link is no longer valid');
    }

    // ---- passwords ----

    async forgotPassword(email: string) {
        const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
        // Same answer whether or not the account exists.
        if (!user) return;
        const recent = await this.prisma.passwordResetToken.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
        if (recent >= 3) return;

        const token = randomBytes(32).toString('base64url');
        await this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
        const link = `${this.env.APP_URL}/reset-password?token=${token}`;
        await this.email.send({
            to: email,
            subject: 'Reset your FairShare password',
            text: `Hi ${user.name},\n\nReset your password here (valid for 30 minutes):\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
            html: `<p>Hi ${escapeHtml(user.name)},</p><p><a href="${link}">Reset your password</a> (valid for 30 minutes).</p><p>If you didn't ask for this, you can ignore this email.</p>`
        });
    }

    async resetPassword(token: string, password: string) {
        const row = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
        if (!row || row.usedAt || row.expiresAt < new Date()) throw badRequest('LINK_EXPIRED', 'This reset link has expired. Ask for a new one.');
        const passwordHash = await this.hashPassword(password);
        await this.prisma.$transaction(async (tx) => {
            const used = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
            if (used.count === 0) throw badRequest('LINK_EXPIRED', 'This reset link was already used');
            // Clicking the emailed link also proves the email.
            await tx.user.update({ where: { id: row.userId }, data: { passwordHash, emailVerifiedAt: new Date() } });
            await tx.passwordResetToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: new Date() } });
            await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        });
    }

    /** Change (or, for Google/phone accounts, set) the password. Other devices are signed out. */
    async changePassword(userId: string, sessionId: string, input: ChangePasswordInput) {
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
        if (user.passwordHash) {
            const ok = input.currentPassword ? await this.verifyPassword(user.passwordHash, input.currentPassword) : false;
            if (!ok) throw badRequest('WRONG_PASSWORD', 'Your current password is not right');
        }
        await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.hashPassword(input.newPassword) } });
        const signedOut = await this.sessions.endAll(userId, sessionId);
        return { signedOutDevices: signedOut };
    }
}

const isBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

function escapeHtml(s: string) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
