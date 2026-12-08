import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Check, Clock, PartyPopper, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Amount, Avatar, Badge, Card, Empty, ListSkeleton, SectionTitle } from '../../components/ui/misc';
import { errorMessage } from '../../lib/api';
import { money, timeAgo } from '../../lib/format';
import { paymentApi, useBalances, useInvalidateGroup, usePayments } from '../../lib/queries';
import type { Payment } from '../../lib/types';
import type { GroupContext } from '../../pages/GroupPage';
import { SettleDialog, type SettleDraft } from './SettleDialog';

export function BalancesTab({ ctx }: { ctx: GroupContext }) {
    const { group, me, memberName } = ctx;
    const { data, isLoading } = useBalances(group.id);
    const history = usePayments(group.id);
    const [draft, setDraft] = useState<SettleDraft | null>(null);

    if (isLoading || !data) {
        return (
            <Card className="p-4">
                <ListSkeleton />
            </Card>
        );
    }

    const balanceOf = new Map(data.balances.map((b) => [b.memberId, b.amount]));
    const members = group.members.filter((m) => !m.leftAt || (balanceOf.get(m.id) ?? 0) !== 0);
    const mine = data.plan.filter((t) => t.fromMemberId === me.id || t.toMemberId === me.id);
    const others = data.plan.filter((t) => t.fromMemberId !== me.id && t.toMemberId !== me.id);
    const done = history.data?.filter((p) => p.status === 'CONFIRMED') ?? [];
    const maxBalance = Math.max(1, ...members.map((m) => Math.abs(balanceOf.get(m.id) ?? 0)));

    return (
        <div className="stagger space-y-7">
            {data.pending.length > 0 && (
                <section>
                    <SectionTitle>Waiting for confirmation</SectionTitle>
                    <Card className="divide-y divide-border">
                        {data.pending.map((p) => (
                            <PendingRow key={p.id} payment={p} groupId={group.id} meId={me.id} />
                        ))}
                    </Card>
                </section>
            )}

            <section>
                <SectionTitle>{data.simplifyDebts ? 'Suggested payments' : 'Who owes whom'}</SectionTitle>
                {data.plan.length === 0 ? (
                    <Card>
                        <Empty icon={<PartyPopper className="h-6 w-6" />} title="Everyone is settled up">
                            Nothing to pay. Add an expense when the next bill comes in.
                        </Empty>
                    </Card>
                ) : (
                    <Card className="divide-y divide-border">
                        {[...mine, ...others].map((t) => {
                            const involvesMe = t.fromMemberId === me.id || t.toMemberId === me.id;
                            return (
                                <div key={`${t.fromMemberId}-${t.toMemberId}`} className="flex items-center gap-3 px-4 py-3">
                                    <Avatar name={memberName(t.fromMemberId)} size="sm" />
                                    <div className="min-w-0 flex-1 text-sm">
                                        <p className="truncate">
                                            <span className="font-medium">{memberName(t.fromMemberId)}</span>
                                            <ArrowRight className="mx-1 inline h-3.5 w-3.5 text-subtle" />
                                            <span className="font-medium">{memberName(t.toMemberId)}</span>
                                        </p>
                                        <p className="font-semibold tabular">{money(t.amount, group.currency)}</p>
                                    </div>
                                    {(involvesMe || ctx.canManage) && !group.archived && (
                                        <Button size="sm" variant={involvesMe ? 'primary' : 'outline'} onClick={() => setDraft({ fromMemberId: t.fromMemberId, toMemberId: t.toMemberId, amount: t.amount })}>
                                            {t.fromMemberId === me.id ? 'Settle up' : 'Record'}
                                        </Button>
                                    )}
                                </div>
                            );
                        })}
                    </Card>
                )}
                {data.simplifyDebts && data.plan.length > 1 && <p className="mt-2 px-1 text-xs text-muted">Debts are simplified so the group needs the fewest payments. You can turn this off in group settings.</p>}
            </section>

            <section>
                <SectionTitle>Balances</SectionTitle>
                <Card className="divide-y divide-border">
                    {members.map((m, i) => {
                        const b = balanceOf.get(m.id) ?? 0;
                        const width = `${(Math.abs(b) / maxBalance) * 50}%`;
                        return (
                            <div key={m.id} className="px-4 py-3 text-sm">
                                <div className="flex items-center gap-3">
                                    <Avatar name={m.name} src={m.avatarUrl} size="sm" muted={!!m.leftAt} />
                                    <span className="flex-1">
                                        {m.id === me.id ? 'You' : m.name} {m.leftAt && <Badge>left</Badge>}
                                    </span>
                                    {b === 0 ? <span className="text-muted">settled</span> : <Amount value={b} currency={group.currency} />}
                                </div>
                                {/* Owed to the right of centre, owing to the left. */}
                                <div className="relative mt-2 ml-11 h-1.5 rounded-full bg-surface-2" aria-hidden>
                                    <span className="absolute top-0 left-1/2 h-full w-px bg-border" />
                                    {b !== 0 && (
                                        <span
                                            className={b > 0 ? 'grow-x absolute top-0 left-1/2 h-full rounded-r-full bg-owed' : 'absolute top-0 right-1/2 h-full origin-right rounded-l-full bg-owe [animation:grow-x_0.9s_cubic-bezier(0.2,0.8,0.2,1)_backwards]'}
                                            style={{ width, animationDelay: `${i * 0.05}s` }}
                                        />
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </Card>
            </section>

            {done.length > 0 && (
                <section>
                    <SectionTitle>Payments</SectionTitle>
                    <Card className="divide-y divide-border">
                        {done.slice(0, 20).map((p) => (
                            <div key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                                <Check className="h-4 w-4 text-owed" />
                                <span className="flex-1">
                                    {p.from.memberId === me.id ? 'You' : p.from.name} paid {p.to.memberId === me.id ? 'you' : p.to.name}
                                    <span className="block text-xs text-subtle">
                                        {p.method.toLowerCase()} · {timeAgo(p.createdAt)}
                                    </span>
                                </span>
                                <span className="font-medium tabular">{money(p.amount, p.currency)}</span>
                            </div>
                        ))}
                    </Card>
                </section>
            )}

            {!group.archived && (
                <Button variant="outline" block onClick={() => setDraft({ fromMemberId: me.id, toMemberId: '', amount: 0 })}>
                    Record a different payment
                </Button>
            )}

            {draft && <SettleDialog ctx={ctx} draft={draft} onClose={() => setDraft(null)} />}
        </div>
    );
}

function PendingRow({ payment: p, groupId, meId }: { payment: Payment; groupId: string; meId: string }) {
    const invalidate = useInvalidateGroup();
    const act = useMutation({
        mutationFn: (action: 'CONFIRM' | 'REJECT' | 'CANCEL') => paymentApi.respond(groupId, p.id, action),
        onSuccess: (_r, action) => {
            void invalidate(groupId);
            toast.success(action === 'CONFIRM' ? 'Payment confirmed' : action === 'REJECT' ? 'Payment rejected' : 'Payment cancelled');
        },
        onError: (err) => toast.error(errorMessage(err))
    });

    return (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <Clock className="h-4 w-4 text-warn" />
            <div className="min-w-0 flex-1">
                <p>
                    {p.from.memberId === meId ? (
                        <>
                            You paid <span className="font-medium">{p.to.name}</span>, waiting for them to confirm
                        </>
                    ) : (
                        <>
                            <span className="font-medium">{p.from.name}</span> says they paid <span className="font-medium">{p.to.memberId === meId ? 'you' : p.to.name}</span>
                        </>
                    )}
                </p>
                <p className="text-xs text-muted">
                    <span className="font-semibold tabular text-fg">{money(p.amount, p.currency)}</span> · {p.method.toLowerCase()} · {timeAgo(p.createdAt)}
                </p>
            </div>
            {p.canRespond && (
                <div className="flex gap-2">
                    <Button size="sm" onClick={() => act.mutate('CONFIRM')} loading={act.isPending && act.variables === 'CONFIRM'}>
                        <Check className="h-4 w-4" /> Got it
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => act.mutate('REJECT')} aria-label="Reject">
                        <X className="h-4 w-4" />
                    </Button>
                </div>
            )}
            {p.canCancel && (
                <Button size="sm" variant="ghost" onClick={() => act.mutate('CANCEL')} loading={act.isPending}>
                    Cancel
                </Button>
            )}
            {!p.canRespond && !p.canCancel && <Badge tone="warn">pending</Badge>}
        </div>
    );
}
