import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
    changePasswordSchema,
    googleLoginSchema,
    loginSchema,
    passwordResetRequestSchema,
    passwordResetSchema,
    phoneOtpRequestSchema,
    phoneOtpVerifySchema,
    refreshSchema,
    registerSchema,
    verifyEmailSchema,
    type ChangePasswordInput,
    type GoogleLoginInput,
    type LoginInput,
    type PasswordResetInput,
    type PasswordResetRequestInput,
    type PhoneOtpRequestInput,
    type PhoneOtpVerifyInput,
    type RegisterInput
} from '@fairshare/shared';
import type { Request, Response } from 'express';
import { CurrentUser, Public, type AuthUser } from '../common/current-user';
import { unauthorized } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { ENV, Env } from '../config/env';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { ClientMeta, IssuedTokens, SessionService } from './session.service';

export const REFRESH_COOKIE = 'fs_rt';
const COOKIE_PATH = '/api/v1/auth';

/** Tight limits on the endpoints people (or bots) can hammer without an account. */
let authLimit = 10;
/** Set from AUTH_RATE_LIMIT_PER_MINUTE; load tests on staging raise it. OTP sends stay fixed (they cost money). */
export const setAuthRateLimit = (perMinute: number) => {
    authLimit = perMinute;
};
const strict = { default: { limit: () => authLimit, ttl: 60_000 } };
const otpLimit = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
    constructor(
        private readonly auth: AuthService,
        private readonly sessions: SessionService,
        private readonly users: UsersService,
        @Inject(ENV) private readonly env: Env
    ) {}

    private meta(req: Request): ClientMeta {
        return { userAgent: req.headers['user-agent'], ip: req.ip };
    }

    /** Android and Windows apps keep the refresh token in secure storage; browsers get an httpOnly cookie. */
    private isNative(req: Request) {
        const client = req.headers['x-fairshare-client'];
        return client === 'android' || client === 'windows' || client === 'ios';
    }

    private async respond(req: Request, res: Response, tokens: IssuedTokens & { isNewUser?: boolean }) {
        const native = this.isNative(req);
        if (!native) {
            res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...this.cookieOptions(), maxAge: this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
        }
        const user = await this.users.profile(tokens.userId);
        return {
            accessToken: tokens.accessToken,
            expiresIn: tokens.expiresIn,
            ...(native ? { refreshToken: tokens.refreshToken } : {}),
            ...(tokens.isNewUser !== undefined ? { isNewUser: tokens.isNewUser } : {}),
            user
        };
    }

    private cookieOptions() {
        return {
            httpOnly: true,
            secure: this.env.NODE_ENV === 'production' || this.env.AUTH_COOKIE_SAMESITE === 'none',
            sameSite: this.env.AUTH_COOKIE_SAMESITE,
            path: COOKIE_PATH
        } as const;
    }

    /** Browsers only drop a cookie when the attributes match the ones it was set with. */
    private clearCookie(res: Response) {
        res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
    }

    @Public()
    @Throttle(strict)
    @Post('register')
    async register(@Body(new ZodPipe(registerSchema)) body: RegisterInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.respond(req, res, await this.auth.register(body, this.meta(req)));
    }

    @Public()
    @Throttle(strict)
    @HttpCode(200)
    @Post('login')
    async login(@Body(new ZodPipe(loginSchema)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.respond(req, res, await this.auth.login(body, this.meta(req)));
    }

    @Public()
    @Throttle(strict)
    @HttpCode(200)
    @Post('google')
    async google(@Body(new ZodPipe(googleLoginSchema)) body: GoogleLoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.respond(req, res, await this.auth.loginWithGoogle(body.idToken, this.meta(req)));
    }

    @Public()
    @Throttle(otpLimit)
    @HttpCode(200)
    @Post('otp/request')
    requestOtp(@Body(new ZodPipe(phoneOtpRequestSchema)) body: PhoneOtpRequestInput) {
        return this.auth.requestOtp(body.phone);
    }

    @Public()
    @Throttle(strict)
    @HttpCode(200)
    @Post('otp/verify')
    async verifyOtp(@Body(new ZodPipe(phoneOtpVerifySchema)) body: PhoneOtpVerifyInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        return this.respond(req, res, await this.auth.verifyOtp(body, this.meta(req)));
    }

    /** Adds a verified phone number to the signed-in account (send a code with otp/request first). */
    @Throttle(strict)
    @HttpCode(200)
    @Post('phone/verify')
    async verifyPhone(@CurrentUser() user: AuthUser, @Body(new ZodPipe(phoneOtpVerifySchema)) body: PhoneOtpVerifyInput) {
        await this.auth.verifyPhoneForUser(user.id, body.phone, body.code);
        return this.users.profile(user.id);
    }

    @Public()
    @HttpCode(200)
    @Post('refresh')
    async refresh(@Body(new ZodPipe(refreshSchema)) body: { refreshToken?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        const token = body.refreshToken ?? (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
        if (!token) throw unauthorized('Please sign in');
        try {
            return await this.respond(req, res, await this.sessions.refresh(token, this.meta(req)));
        } catch (err) {
            if ((err as { status?: number }).status === 401) this.clearCookie(res);
            throw err;
        }
    }

    @Public()
    @HttpCode(200)
    @Post('logout')
    async logout(@Body(new ZodPipe(refreshSchema)) body: { refreshToken?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
        const token = body.refreshToken ?? (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
        if (token) await this.sessions.endByToken(token);
        this.clearCookie(res);
        return { ok: true };
    }

    @HttpCode(200)
    @Post('logout-all')
    async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
        const count = await this.sessions.endAll(user.id);
        this.clearCookie(res);
        return { signedOutDevices: count };
    }

    @Get('sessions')
    listSessions(@CurrentUser() user: AuthUser) {
        return this.sessions.list(user.id, user.sessionId);
    }

    @Delete('sessions/:sessionId')
    async endSession(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
        await this.sessions.end(user.id, sessionId);
        return { ok: true };
    }

    @Public()
    @Throttle(otpLimit)
    @HttpCode(200)
    @Post('password/forgot')
    async forgot(@Body(new ZodPipe(passwordResetRequestSchema)) body: PasswordResetRequestInput) {
        await this.auth.forgotPassword(body.email);
        return { ok: true, message: 'If that email has an account, a reset link is on its way.' };
    }

    @Public()
    @Throttle(strict)
    @HttpCode(200)
    @Post('password/reset')
    async reset(@Body(new ZodPipe(passwordResetSchema)) body: PasswordResetInput, @Res({ passthrough: true }) res: Response) {
        await this.auth.resetPassword(body.token, body.password);
        this.clearCookie(res);
        return { ok: true };
    }

    @Throttle(strict)
    @HttpCode(200)
    @Post('password/change')
    changePassword(@CurrentUser() user: AuthUser, @Body(new ZodPipe(changePasswordSchema)) body: ChangePasswordInput) {
        return this.auth.changePassword(user.id, user.sessionId, body);
    }

    @Public()
    @HttpCode(200)
    @Post('email/verify')
    async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: { token: string }) {
        await this.auth.verifyEmail(body.token);
        return { ok: true };
    }

    @Throttle(otpLimit)
    @HttpCode(200)
    @Post('email/resend')
    resendVerification(@CurrentUser() user: AuthUser) {
        return this.auth.sendVerificationEmail(user.id);
    }
}
