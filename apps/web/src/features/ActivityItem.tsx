import { CircleDollarSign, MessageCircle, Pencil, Receipt, RotateCcw, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { money, timeAgo } from '../lib/format';
import type { Activity } from '../lib/types';

function describe(a: Activity): { icon: ReactNode; text: ReactNode } {
    const who = a.isMine ? 'You' : (a.actor?.name ?? 'Someone');
    const d = (a.data ?? {}) as Record<string, string | number | boolean | undefined>;
    const quote = (s: unknown) => <span className="font-medium">“{String(s ?? '')}”</span>;
    switch (a.type) {
        case 'expense.created':
            return { icon: <Receipt />, text: <>{who} added {quote(d.description)} · {money(Number(d.amount ?? 0))}</> };
        case 'expense.updated':
            return { icon: <Pencil />, text: <>{who} edited {quote(d.description)}</> };
        case 'expense.deleted':
            return { icon: <Trash2 />, text: <>{who} deleted {quote(d.description)}</> };
        case 'expense.restored':
            return { icon: <RotateCcw />, text: <>{who} restored {quote(d.description)}</> };
        case 'comment.created':
            return { icon: <MessageCircle />, text: <>{who} commented on {quote(d.description)}</> };
        case 'payment.created':
            return { icon: <CircleDollarSign />, text: <>{who} recorded {d.from} → {d.to} · {money(Number(d.amount ?? 0))}</> };
        case 'payment.confirmed':
            return { icon: <CircleDollarSign />, text: <>{who} confirmed {d.from} paid {d.to} {money(Number(d.amount ?? 0))}</> };
        case 'payment.rejected':
            return { icon: <CircleDollarSign />, text: <>{who} rejected a payment from {d.from}</> };
        case 'payment.cancelled':
            return { icon: <CircleDollarSign />, text: <>{who} cancelled a payment to {d.to}</> };
        case 'member.joined':
            return { icon: <UserPlus />, text: <>{a.isMine ? 'You' : String(d.name ?? who)} joined</> };
        case 'member.added':
            return { icon: <UserPlus />, text: <>{who} added {String(d.name)}</> };
        case 'member.left':
            return { icon: <UserMinus />, text: <>{String(d.name ?? who)} left</> };
        case 'member.removed':
            return { icon: <UserMinus />, text: <>{who} removed {String(d.name)}</> };
        case 'group.created':
            return { icon: <Users />, text: <>{who} created the group</> };
        case 'group.imported':
            return { icon: <Users />, text: <>History imported from FairShare v1</> };
        default:
            return { icon: <Users />, text: <>{who} updated the group</> };
    }
}

const tint = (type: string) =>
    type.startsWith('payment.') ? 'bg-owed-soft text-owed' : type.startsWith('expense.') || type.startsWith('comment.') ? 'bg-brand-soft text-brand-ink' : 'bg-surface-2 text-muted';

export function ActivityItem({ activity, showGroup }: { activity: Activity; showGroup?: boolean }) {
    const { icon, text } = describe(activity);
    return (
        <li className="flex gap-3 py-3">
            <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full [&>svg]:h-4 [&>svg]:w-4 ${tint(activity.type)}`}>{icon}</span>
            <div className="min-w-0 text-sm">
                <p className="leading-snug">{text}</p>
                <p className="mt-0.5 text-xs text-subtle">
                    {showGroup && (
                        <>
                            <Link to={`/groups/${activity.groupId}`} className="hover:text-brand">
                                {activity.groupName}
                            </Link>{' '}
                            ·{' '}
                        </>
                    )}
                    {timeAgo(activity.createdAt)}
                </p>
            </div>
        </li>
    );
}
