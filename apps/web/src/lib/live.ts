import { SERVER_EVENTS } from '@fairshare/shared/events';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { API_URL, getAccessToken, refreshSession } from './api';
import { keys } from './queries';

// When the web app reaches the API through its own domain (Vercel rewrite), WebSockets can't
// follow, so live updates connect to the API host directly. They authenticate with the access
// token, not the cookie, so the cross-site cookie problem doesn't apply to them.
const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || new URL(API_URL, window.location.origin).origin).replace(/\/+$/, '');

/**
 * One socket per signed-in session. The server pushes group changes; the app only
 * invalidates the affected queries, so the data still comes from the REST API.
 */
export function useLiveUpdates(userId: string | undefined) {
    const qc = useQueryClient();

    useEffect(() => {
        if (!userId) return;
        const socket: Socket = io(SOCKET_URL, {
            transports: ['websocket'],
            auth: (cb) => cb({ token: getAccessToken() })
        });

        socket.on('connect_error', async () => {
            // Usually an expired access token: refresh and let socket.io retry.
            await refreshSession();
        });

        const touchGroup = (payload: { groupId?: string; entityId?: string } & Record<string, unknown>) => {
            const groupId = (payload.groupId as string | undefined) ?? ((payload.expense as { groupId?: string } | undefined)?.groupId);
            if (groupId) qc.invalidateQueries({ queryKey: ['group', groupId] });
            qc.invalidateQueries({ queryKey: keys.summary });
            qc.invalidateQueries({ queryKey: keys.groups });
            qc.invalidateQueries({ queryKey: ['activity'] });
        };

        for (const event of [
            SERVER_EVENTS.groupUpdated,
            SERVER_EVENTS.memberJoined,
            SERVER_EVENTS.memberLeft,
            SERVER_EVENTS.expenseCreated,
            SERVER_EVENTS.expenseUpdated,
            SERVER_EVENTS.expenseDeleted,
            SERVER_EVENTS.paymentCreated,
            SERVER_EVENTS.paymentUpdated
        ]) {
            socket.on(event, touchGroup);
        }
        socket.on(SERVER_EVENTS.groupDeleted, () => {
            qc.invalidateQueries({ queryKey: keys.groups });
            qc.invalidateQueries({ queryKey: keys.summary });
        });
        socket.on(SERVER_EVENTS.inviteReceived, () => {
            qc.invalidateQueries({ queryKey: keys.invites });
            qc.invalidateQueries({ queryKey: keys.summary });
        });
        socket.on(SERVER_EVENTS.notification, (n: { title: string; body: string }) => {
            qc.invalidateQueries({ queryKey: keys.notifications });
            toast(n.title, { description: n.body });
        });

        return () => {
            socket.close();
        };
    }, [userId, qc]);
}
