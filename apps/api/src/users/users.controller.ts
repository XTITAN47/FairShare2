import { Body, Controller, Get, Patch, Query } from '@nestjs/common';
import { paginationSchema, updateProfileSchema, type Pagination, type UpdateProfileInput } from '@fairshare/shared';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { GroupsService } from '../groups/groups.service';
import { UsersService } from './users.service';

export const activityQuery = paginationSchema.extend({ groupId: z.string().optional() });

@Controller()
export class UsersController {
    constructor(
        private readonly users: UsersService,
        private readonly groups: GroupsService,
        private readonly activity: ActivityService
    ) {}

    @Get('me')
    me(@CurrentUser() user: AuthUser) {
        return this.users.profile(user.id);
    }

    @Patch('me')
    update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: UpdateProfileInput) {
        return this.users.update(user.id, body);
    }

    /** Everything the home screen needs in one request. */
    @Get('me/summary')
    async summary(@CurrentUser() user: AuthUser) {
        const [groups, invites, activity] = await Promise.all([
            this.groups.listForUser(user.id),
            this.groups.myInvites(user.id),
            this.activity.list(user.id, { limit: 10 })
        ]);
        const active = groups.filter((g) => !g.archived);
        return {
            totals: {
                owe: active.reduce((s, g) => s + Math.max(-g.myBalance, 0), 0),
                owed: active.reduce((s, g) => s + Math.max(g.myBalance, 0), 0)
            },
            groups,
            invites,
            recentActivity: activity.items
        };
    }

    @Get('activity')
    feed(@CurrentUser() user: AuthUser, @Query(new ZodPipe(activityQuery)) q: Pagination & { groupId?: string }) {
        return this.activity.list(user.id, { groupId: q.groupId, cursor: q.cursor, limit: q.limit });
    }
}
