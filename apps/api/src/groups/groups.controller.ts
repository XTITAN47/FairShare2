import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
    addPlaceholderMemberSchema,
    createGroupSchema,
    inviteMemberSchema,
    joinByLinkSchema,
    respondInviteSchema,
    transferOwnershipSchema,
    updateGroupSchema,
    updateMemberRoleSchema,
    type CreateGroupInput,
    type InviteMemberInput,
    type RespondInviteInput,
    type UpdateGroupInput
} from '@fairshare/shared';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { GroupsService } from './groups.service';

@Controller('groups')
export class GroupsController {
    constructor(private readonly groups: GroupsService) {}

    @Get()
    list(@CurrentUser() user: AuthUser) {
        return this.groups.listForUser(user.id);
    }

    @Post()
    create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createGroupSchema)) body: CreateGroupInput) {
        return this.groups.create(user.id, body);
    }

    @Get('join/:token')
    previewLink(@CurrentUser() user: AuthUser, @Param('token') token: string) {
        return this.groups.previewInviteLink(token, user.id);
    }

    @Post('join/:token')
    @HttpCode(200)
    joinByLink(@CurrentUser() user: AuthUser, @Param('token') token: string, @Body(new ZodPipe(joinByLinkSchema)) body: { claimMemberId?: string }) {
        return this.groups.joinByLink(token, user.id, body.claimMemberId);
    }

    @Get(':groupId')
    detail(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.groups.detail(groupId, user.id);
    }

    @Patch(':groupId')
    update(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(updateGroupSchema)) body: UpdateGroupInput) {
        return this.groups.update(groupId, user.id, body);
    }

    @Delete(':groupId')
    remove(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.groups.remove(groupId, user.id);
    }

    @Post(':groupId/leave')
    @HttpCode(200)
    leave(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.groups.leave(groupId, user.id);
    }

    @Post(':groupId/members')
    addPlaceholder(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(addPlaceholderMemberSchema)) body: { name: string }) {
        return this.groups.addPlaceholder(groupId, user.id, body.name);
    }

    @Patch(':groupId/members/:memberId')
    setRole(
        @CurrentUser() user: AuthUser,
        @Param('groupId') groupId: string,
        @Param('memberId') memberId: string,
        @Body(new ZodPipe(updateMemberRoleSchema)) body: { role: 'ADMIN' | 'MEMBER' }
    ) {
        return this.groups.setRole(groupId, user.id, memberId, body.role);
    }

    @Delete(':groupId/members/:memberId')
    removeMember(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('memberId') memberId: string) {
        return this.groups.removeMember(groupId, user.id, memberId);
    }

    @Post(':groupId/transfer-ownership')
    @HttpCode(200)
    transfer(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(transferOwnershipSchema)) body: { memberId: string }) {
        return this.groups.transferOwnership(groupId, user.id, body.memberId);
    }

    @Post(':groupId/invites')
    invite(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body(new ZodPipe(inviteMemberSchema)) body: InviteMemberInput) {
        return this.groups.invite(groupId, user.id, body);
    }

    @Get(':groupId/invites')
    listInvites(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.groups.listGroupInvites(groupId, user.id);
    }

    @Delete(':groupId/invites/:inviteId')
    revokeInvite(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('inviteId') inviteId: string) {
        return this.groups.revokeInvite(groupId, user.id, inviteId);
    }

    @Post(':groupId/invite-link/reset')
    @HttpCode(200)
    resetLink(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
        return this.groups.resetInviteLink(groupId, user.id);
    }
}

@Controller('invites')
export class InvitesController {
    constructor(private readonly groups: GroupsService) {}

    @Get()
    mine(@CurrentUser() user: AuthUser) {
        return this.groups.myInvites(user.id);
    }

    @Post(':inviteId/respond')
    @HttpCode(200)
    respond(@CurrentUser() user: AuthUser, @Param('inviteId') inviteId: string, @Body(new ZodPipe(respondInviteSchema)) body: RespondInviteInput) {
        return this.groups.respondToInvite(user.id, inviteId, body.accept, body.claimMemberId);
    }
}
