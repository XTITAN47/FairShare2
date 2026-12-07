import { clsx } from 'clsx';
import { ChevronRight, Plus, Users } from 'lucide-react';
import { Link, useOutletContext } from 'react-router';
import type { ShellContext } from '../components/AppShell';
import { Button } from '../components/ui/button';
import { Amount, Card, Empty, ListSkeleton, SectionTitle, Skeleton } from '../components/ui/misc';
import { ActivityItem } from '../features/ActivityItem';
import { InviteCard } from '../features/InviteCard';
import { useMe } from '../lib/auth';
import { money } from '../lib/format';
import { useSummary } from '../lib/queries';
import type { GroupSummary } from '../lib/types';

export function HomePage() {
    const me = useMe();
    const { openCreateGroup } = useOutletContext<ShellContext>();
    const { data, isLoading, error, refetch } = useSummary();

    if (error) {
        return (
            <Empty title="Couldn't load your groups" action={<Button onClick={() => refetch()}>Try again</Button>}>
                {(error as Error).message}
            </Empty>
        );
    }

    const active = data?.groups.filter((g) => !g.archived) ?? [];
    const archived = data?.groups.filter((g) => g.archived) ?? [];
    const net = (data?.totals.owed ?? 0) - (data?.totals.owe ?? 0);

    return (
        <div className="space-y-8 animate-in">
            <section>
                <p className="text-sm text-muted">Hi {me.name.split(' ')[0]} 👋</p>
                {isLoading ? (
                    <Skeleton className="mt-2 h-24 w-full rounded-2xl" />
                ) : (
                    <Card className="mt-3 overflow-hidden">
                        <div className="p-5">
                            <p className="text-sm text-muted">Overall</p>
                            <p className={clsx('mt-1 text-3xl font-semibold tracking-tight tabular', net > 0 ? 'text-owed' : net < 0 ? 'text-owe' : '')}>
                                {net === 0 ? 'All settled' : net > 0 ? `You get back ${money(net)}` : `You owe ${money(net)}`}
                            </p>
                        </div>
                        <div className="grid grid-cols-2 divide-x divide-border border-t border-border text-sm">
                            <div className="p-4">
                                <p className="text-muted">You owe</p>
                                <Amount value={-(data?.totals.owe ?? 0)} className="text-base" />
                            </div>
                            <div className="p-4">
                                <p className="text-muted">You're owed</p>
                                <Amount value={data?.totals.owed ?? 0} className="text-base" />
                            </div>
                        </div>
                    </Card>
                )}
            </section>

            {!!data?.invites.length && (
                <section>
                    <SectionTitle>Invites</SectionTitle>
                    <div className="space-y-3">
                        {data.invites.map((i) => (
                            <InviteCard key={i.id} invite={i} />
                        ))}
                    </div>
                </section>
            )}

            <section>
                <SectionTitle
                    action={
                        <Button size="sm" variant="ghost" onClick={openCreateGroup} className="text-brand">
                            <Plus className="h-4 w-4" /> New group
                        </Button>
                    }
                >
                    Groups
                </SectionTitle>
                {isLoading ? (
                    <Card className="p-4">
                        <ListSkeleton />
                    </Card>
                ) : active.length === 0 ? (
                    <Card>
                        <Empty icon={<Users className="h-6 w-6" />} title="No groups yet" action={<Button onClick={openCreateGroup}>Create your first group</Button>}>
                            Make a group for a trip or your flat, then invite people by email, phone or a link.
                        </Empty>
                    </Card>
                ) : (
                    <Card className="divide-y divide-border">
                        {active.map((g) => (
                            <GroupRow key={g.id} group={g} />
                        ))}
                    </Card>
                )}
                {archived.length > 0 && (
                    <details className="mt-3">
                        <summary className="cursor-pointer px-1 text-sm text-muted">Archived ({archived.length})</summary>
                        <Card className="mt-2 divide-y divide-border opacity-80">
                            {archived.map((g) => (
                                <GroupRow key={g.id} group={g} />
                            ))}
                        </Card>
                    </details>
                )}
            </section>

            {!!data?.recentActivity.length && (
                <section>
                    <SectionTitle
                        action={
                            <Link to="/activity" className="text-sm text-brand">
                                See all
                            </Link>
                        }
                    >
                        Recent activity
                    </SectionTitle>
                    <Card className="px-4">
                        <ul className="divide-y divide-border">
                            {data.recentActivity.slice(0, 5).map((a) => (
                                <ActivityItem key={a.id} activity={a} showGroup />
                            ))}
                        </ul>
                    </Card>
                </section>
            )}
        </div>
    );
}

function GroupRow({ group: g }: { group: GroupSummary }) {
    return (
        <Link to={`/groups/${g.id}`} className="flex items-center gap-3 px-4 py-3.5 transition first:rounded-t-(--radius-card) last:rounded-b-(--radius-card) hover:bg-surface-2">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-lg font-semibold text-brand-ink">{g.name.trim()[0]?.toUpperCase()}</span>
            <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{g.name}</p>
                <p className="text-xs text-muted">
                    {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'} · {money(g.totalSpent, g.currency)} spent
                </p>
            </div>
            <div className="text-right text-sm">
                {g.myBalance === 0 ? (
                    <span className="text-muted">settled</span>
                ) : (
                    <>
                        <p className="text-xs text-muted">{g.myBalance > 0 ? 'you get' : 'you owe'}</p>
                        <Amount value={g.myBalance} currency={g.currency} />
                    </>
                )}
            </div>
            <ChevronRight className="h-4 w-4 text-subtle" />
        </Link>
    );
}
