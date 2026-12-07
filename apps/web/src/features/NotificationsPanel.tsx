import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { BellOff } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Empty, ListSkeleton } from '../components/ui/misc';
import { post } from '../lib/api';
import { timeAgo } from '../lib/format';
import { keys, useNotifications } from '../lib/queries';

export function NotificationsPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const { data, isLoading } = useNotifications();
    const qc = useQueryClient();
    const navigate = useNavigate();
    const markAll = useMutation({
        mutationFn: () => post('/notifications/read', { ids: 'all' }),
        onSuccess: () => qc.invalidateQueries({ queryKey: keys.notifications })
    });

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title="Notifications"
            footer={
                data?.unread ? (
                    <Button variant="secondary" block onClick={() => markAll.mutate()} loading={markAll.isPending}>
                        Mark all as read
                    </Button>
                ) : undefined
            }
        >
            {isLoading ? (
                <ListSkeleton rows={3} />
            ) : !data?.items.length ? (
                <Empty icon={<BellOff className="h-6 w-6" />} title="Nothing yet">
                    You'll hear about new expenses, payments and invites here.
                </Empty>
            ) : (
                <ul className="-mx-2 divide-y divide-border">
                    {data.items.map((n) => {
                        const groupId = n.data?.groupId as string | undefined;
                        return (
                            <li key={n.id}>
                                <button
                                    className="flex w-full gap-3 rounded-xl px-2 py-3 text-left hover:bg-surface-2"
                                    onClick={() => {
                                        if (!n.readAt) void post('/notifications/read', { ids: [n.id] }).then(() => qc.invalidateQueries({ queryKey: keys.notifications }));
                                        if (groupId && n.type !== 'group.deleted') {
                                            onOpenChange(false);
                                            navigate(`/groups/${groupId}`);
                                        }
                                    }}
                                >
                                    <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand')} aria-hidden />
                                    <span className="min-w-0 text-sm">
                                        <span className="block font-medium">{n.title}</span>
                                        <span className="block text-muted">{n.body}</span>
                                        <span className="mt-0.5 block text-xs text-subtle">{timeAgo(n.createdAt)}</span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Dialog>
    );
}
