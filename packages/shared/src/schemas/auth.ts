import { z } from 'zod';
import { emailSchema, nameSchema, passwordSchema, phoneSchema } from './common';

export const registerSchema = z.object({
    name: nameSchema,
    email: emailSchema,
    phone: phoneSchema.optional(),
    password: passwordSchema
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
    email: emailSchema,
    password: z.string().min(1).max(128)
});
export type LoginInput = z.infer<typeof loginSchema>;

export const googleLoginSchema = z.object({
    idToken: z.string().min(20)
});
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;

export const phoneOtpRequestSchema = z.object({
    phone: phoneSchema
});
export type PhoneOtpRequestInput = z.infer<typeof phoneOtpRequestSchema>;

export const phoneOtpVerifySchema = z.object({
    phone: phoneSchema,
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
    /** Needed only when the phone number has no account yet. */
    name: nameSchema.optional()
});
export type PhoneOtpVerifyInput = z.infer<typeof phoneOtpVerifySchema>;

export const passwordResetRequestSchema = z.object({
    email: emailSchema
});
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;

export const passwordResetSchema = z.object({
    token: z.string().min(20),
    password: passwordSchema
});
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;

export const changePasswordSchema = z.object({
    /** Not needed when the account has no password yet (Google or phone sign-up). */
    currentPassword: z.string().max(128).optional(),
    newPassword: passwordSchema
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const verifyEmailSchema = z.object({
    token: z.string().min(20).max(2000)
});

export const refreshSchema = z.object({
    /** Native apps send it here; browsers rely on the httpOnly cookie. */
    refreshToken: z.string().min(20).max(200).optional()
});

export const updateProfileSchema = z.object({
    name: nameSchema.optional(),
    upiId: z
        .string()
        .trim()
        .regex(/^[\w.-]{2,256}@[a-zA-Z]{2,64}$/, 'Enter a valid UPI ID')
        .optional()
        .or(z.literal('')),
    defaultCurrency: z.string().regex(/^[A-Z]{3}$/).optional()
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** Shape of the token pair returned by every login method. */
export interface AuthTokens {
    accessToken: string;
    /** Only returned in the body for native apps; browsers get an httpOnly cookie. */
    refreshToken?: string;
    expiresIn: number;
}
