import { z } from 'zod';
import { currencySchema, emailSchema, idSchema, nameSchema, phoneSchema } from './common';

export const GROUP_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];

export const createGroupSchema = z.object({
    name: z.string().trim().min(1, 'Group name is required').max(80),
    description: z.string().trim().max(500).optional(),
    currency: currencySchema,
    simplifyDebts: z.boolean().default(true)
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = createGroupSchema.partial().extend({
    archived: z.boolean().optional()
});
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export const inviteMemberSchema = z.union([
    z.object({ email: emailSchema }),
    z.object({ phone: phoneSchema })
]);
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/** A person without an account yet ("Mom"), who can claim the spot later. */
export const addPlaceholderMemberSchema = z.object({
    name: nameSchema
});

/** When accepting, optionally take over a placeholder member's spot (and history). */
export const respondInviteSchema = z.object({
    accept: z.boolean(),
    claimMemberId: idSchema.optional()
});
export type RespondInviteInput = z.infer<typeof respondInviteSchema>;

export const joinByLinkSchema = z.object({
    claimMemberId: idSchema.optional()
});

export const transferOwnershipSchema = z.object({
    memberId: idSchema
});

export const updateMemberRoleSchema = z.object({
    role: z.enum(['ADMIN', 'MEMBER'])
});

export const memberIdParam = z.object({ memberId: idSchema });
