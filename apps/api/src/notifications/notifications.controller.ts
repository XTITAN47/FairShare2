import { Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common';
import { paginationSchema, type Pagination } from '@fairshare/shared';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodPipe } from '../common/zod.pipe';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

const markReadSchema = z.object({ ids: z.union([z.array(z.string()).max(200), z.literal('all')]) });
export const deviceSchema = z.object({ platform: z.enum(['android', 'windows', 'web']), token: z.string().min(10).max(4096) });
export const deviceDeleteSchema = deviceSchema.pick({ token: true });

@Controller('notifications')
export class NotificationsController {
    constructor(
        private readonly notifications: NotificationsService,
        private readonly push: PushService
    ) {}

    @Get()
    list(@CurrentUser() user: AuthUser, @Query(new ZodPipe(paginationSchema)) q: Pagination) {
        return this.notifications.list(user.id, q.cursor, q.limit);
    }

    @Post('read')
    @HttpCode(200)
    markRead(@CurrentUser() user: AuthUser, @Body(new ZodPipe(markReadSchema)) body: z.infer<typeof markReadSchema>) {
        return this.notifications.markRead(user.id, body.ids);
    }

    /** Registers this device for push (the FCM token on Android). */
    @Post('devices')
    @HttpCode(204)
    async addDevice(@CurrentUser() user: AuthUser, @Body(new ZodPipe(deviceSchema)) body: z.infer<typeof deviceSchema>) {
        await this.push.register(user.id, body.platform, body.token);
    }

    @Delete('devices')
    @HttpCode(204)
    async removeDevice(@CurrentUser() user: AuthUser, @Body(new ZodPipe(deviceDeleteSchema)) body: z.infer<typeof deviceDeleteSchema>) {
        await this.push.unregister(user.id, body.token);
    }
}
