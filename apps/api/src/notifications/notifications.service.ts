import { Injectable, Logger } from '@nestjs/common';
import { SERVER_EVENTS } from '@fairshare/shared';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PushService } from './push.service';

export interface NotifyInput {
    type: string;
    title: string;
    body: string;
    data?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
    private readonly logger = new Logger(NotificationsService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly realtime: RealtimeGateway,
        private readonly push: PushService
    ) {}

    /** Stores an in-app notification and pushes it to the user's open sockets. Never throws. */
    async notify(userIds: (string | null | undefined)[], input: NotifyInput) {
        const unique = [...new Set(userIds.filter((u): u is string => !!u))];
        if (unique.length === 0) return;
        try {
            await this.prisma.notification.createMany({
                data: unique.map((userId) => ({
                    userId,
                    type: input.type,
                    title: input.title,
                    body: input.body,
                    data: (input.data ?? undefined) as Prisma.InputJsonValue | undefined
                }))
            });
            for (const userId of unique) {
                this.realtime.toUser(userId, SERVER_EVENTS.notification, { type: input.type, title: input.title, body: input.body, data: input.data });
            }
        } catch (err) {
            this.logger.warn(`notification failed: ${(err as Error).message}`);
        }
        // Phones with the app closed still hear about it. Not awaited: requests should not wait on FCM.
        this.push
            .send(unique, { title: input.title, body: input.body, data: { type: input.type, ...input.data } })
            .catch((err: Error) => this.logger.warn(`push failed: ${err.message}`));
    }

    async list(userId: string, cursor: string | undefined, limit: number) {
        const rows = await this.prisma.notification.findMany({
            where: { userId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
        });
        const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
        return {
            items: rows.slice(0, limit),
            unread,
            nextCursor: rows.length > limit ? rows[limit - 1]!.id : null
        };
    }

    async markRead(userId: string, ids: string[] | 'all') {
        const where = ids === 'all' ? { userId, readAt: null } : { userId, id: { in: ids }, readAt: null };
        const res = await this.prisma.notification.updateMany({ where, data: { readAt: new Date() } });
        return { updated: res.count };
    }
}
