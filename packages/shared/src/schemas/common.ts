import { z } from 'zod';

export const idSchema = z.string().min(1).max(64);

/** Integer minor units, capped at 10 crore rupees per item. */
export const amountSchema = z.number().int().positive().max(10_000_000_00);

export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code').default('INR');

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')).pipe(z.string().max(254));

/** Accepts spaces/dashes, stores digits with optional leading +. Defaults to India (+91) for 10-digit numbers. */
export const phoneSchema = z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s()-]/g, ''))
    .transform((v) => (/^\d{10}$/.test(v) ? `+91${v}` : v))
    .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Enter a valid phone number with country code'));

export const passwordSchema = z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long');

export const nameSchema = z.string().trim().min(1, 'Name is required').max(60);

export const paginationSchema = z.object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30)
});
export type Pagination = z.infer<typeof paginationSchema>;
