import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { paginationSchema, type Pagination } from '@fairshare/shared';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { NotificationsService } from './notifications.service';

const markReadSchema = z.object({ ids: z.union([z.array(z.string()).max(200), z.literal('all')]) });

@Controller('notifications')
export class NotificationsController {
    constructor(private readonly notifications: NotificationsService) {}

    @Get()
    list(@CurrentUser() user: AuthUser, @Query(new ZodPipe(paginationSchema)) q: Pagination) {
        return this.notifications.list(user.id, q.cursor, q.limit);
    }

    @Post('read')
    @HttpCode(200)
    markRead(@CurrentUser() user: AuthUser, @Body(new ZodPipe(markReadSchema)) body: z.infer<typeof markReadSchema>) {
        return this.notifications.markRead(user.id, body.ids);
    }
}
