import { clsx } from 'clsx';
import { History } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Card, Empty, ListSkeleton } from '../components/ui/misc';
import { ActivityItem } from '../features/ActivityItem';
import { useActivity } from '../lib/queries';
import type { Activity } from '../lib/types';

const filters = [
    { key: 'all', label: 'All' },
    { key: 'expense', label: 'Expenses' },
    { key: 'payment', label: 'Payments' },
    { key: 'member', label: 'People' }
] as const;
type Filter = (typeof filters)[number]['key'];

function dayLabel(iso: string) {
    const d = new Date(iso);
    const today = new Date();
    const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return d.toLocaleDateString('en-IN', { weekday: 'long' });
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export default function ActivityPage() {
    const q = useActivity();
    const [filter, setFilter] = useState<Filter>('all');
    const all = q.data?.pages.flatMap((p) => p.items) ?? [];
    const items = filter === 'all' ? all : all.filter((a) => a.type.startsWith(filter === 'expense' ? 'expense.' : filter === 'payment' ? 'payment.' : 'member.') || (filter === 'expense' && a.type === 'comment.created'));

    const days: { label: string; items: Activity[] }[] = [];
    for (const a of items) {
        const label = dayLabel(a.createdAt);
        if (days.at(-1)?.label !== label) days.push({ label, items: [] });
        days.at(-1)!.items.push(a);
    }

    return (
        <div className="animate-in space-y-4">
            <header className="rise">
                <h1 className="font-display text-2xl font-bold md:text-[28px]">Activity</h1>
                <p className="mt-1 text-sm text-muted">Everything that happens across your groups.</p>
            </header>

            <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Show">
                {filters.map((f) => (
                    <button
                        key={f.key}
                        role="radio"
                        aria-checked={filter === f.key}
                        onClick={() => setFilter(f.key)}
                        className={clsx(
                            'shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition',
                            filter === f.key ? 'border-brand bg-brand-soft text-brand-ink' : 'border-border bg-surface text-muted hover:border-brand hover:text-fg'
                        )}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {q.isLoading ? (
                <Card className="p-4">
                    <ListSkeleton rows={6} />
                </Card>
            ) : items.length === 0 ? (
                <Card>
                    <Empty icon={<History className="h-6 w-6" />} title={all.length ? 'Nothing of this kind yet' : 'No activity yet'}>
                        {all.length ? 'Try another filter, or load older activity.' : 'Everything that happens in your groups shows up here.'}
                    </Empty>
                </Card>
            ) : (
                <div className="stagger space-y-5">
                    {days.map((d) => (
                        <section key={d.label}>
                            <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-muted uppercase">{d.label}</h2>
                            <Card className="px-4">
                                <ul className="divide-y divide-border">
                                    {d.items.map((a) => (
                                        <ActivityItem key={a.id} activity={a} showGroup />
                                    ))}
                                </ul>
                            </Card>
                        </section>
                    ))}
                </div>
            )}
            {q.hasNextPage && (
                <Button variant="ghost" block onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
                    Load more
                </Button>
            )}
        </div>
    );
}
