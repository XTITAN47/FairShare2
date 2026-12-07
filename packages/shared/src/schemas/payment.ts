import { z } from 'zod';
import { amountSchema, idSchema } from './common';

export const PAYMENT_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK', 'OTHER'] as const;

/**
 * Record that `fromMemberId` paid `toMemberId`. When the payer records it the
 * payment starts PENDING until the receiver confirms; when the receiver records
 * it, it is CONFIRMED immediately.
 */
export const createPaymentSchema = z
    .object({
        fromMemberId: idSchema,
        toMemberId: idSchema,
        amount: amountSchema,
        method: z.enum(PAYMENT_METHODS).default('UPI'),
        note: z.string().trim().max(200).optional()
    })
    .refine((p) => p.fromMemberId !== p.toMemberId, { message: 'Pick two different people', path: ['toMemberId'] });
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const paymentActionSchema = z.object({
    action: z.enum(['CONFIRM', 'REJECT', 'CANCEL'])
});
