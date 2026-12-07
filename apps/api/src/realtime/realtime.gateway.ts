import { Logger } from '@nestjs/common';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { ServerEventName, ServerEventPayload } from '@fairshare/shared';
import type { Server, Socket } from 'socket.io';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../prisma/prisma.service';

const userRoom = (userId: string) => `user:${userId}`;
const groupRoom = (groupId: string) => `group:${groupId}`;

/**
 * Authenticated socket.io gateway. The handshake must carry the access token
 * (`auth: { token }`). Sockets join their user room and one room per group.
 * Clients only listen; every event is emitted by the server after a write.
 * Credentials are bearer tokens, not cookies, so an open CORS policy is safe here.
 */
@WebSocketGateway({ cors: { origin: true, credentials: false }, transports: ['websocket', 'polling'] })
export class RealtimeGateway implements OnGatewayConnection {
    @WebSocketServer() server: Server;
    private readonly logger = new Logger(RealtimeGateway.name);

    constructor(
        private readonly tokens: TokenService,
        private readonly prisma: PrismaService
    ) {}

    async handleConnection(socket: Socket) {
        try {
            const token = (socket.handshake.auth as { token?: string })?.token;
            if (!token) throw new Error('missing token');
            const { sub } = this.tokens.verifyAccess(token);
            socket.data.userId = sub;
            await socket.join(userRoom(sub));
            const memberships = await this.prisma.groupMember.findMany({
                where: { userId: sub, leftAt: null },
                select: { groupId: true }
            });
            await socket.join(memberships.map((m) => groupRoom(m.groupId)));
        } catch {
            socket.emit('error', { code: 'UNAUTHORIZED' });
            socket.disconnect(true);
        }
    }

    toGroup(groupId: string, event: ServerEventName, payload: ServerEventPayload & Record<string, unknown>) {
        this.server?.to(groupRoom(groupId)).emit(event, { groupId, ...payload });
    }

    toUser(userId: string, event: ServerEventName, payload: Record<string, unknown>) {
        this.server?.to(userRoom(userId)).emit(event, payload);
    }

    joinGroup(userId: string, groupId: string) {
        this.server?.in(userRoom(userId)).socketsJoin(groupRoom(groupId));
    }

    leaveGroup(userId: string, groupId: string) {
        this.server?.in(userRoom(userId)).socketsLeave(groupRoom(groupId));
    }

    closeGroup(groupId: string) {
        this.server?.in(groupRoom(groupId)).socketsLeave(groupRoom(groupId));
        this.logger.debug(`closed room for group ${groupId}`);
    }
}
