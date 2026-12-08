import { clsx } from 'clsx';
import { BarChart3 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Card, Empty, Segmented, Skeleton } from '../components/ui/misc';
import { CATEGORIES } from '../features/categories';
import { CHART_COLORS, colorFor } from '../lib/colors';
import { initials, money, monthLabel } from '../lib/format';
import { useBalances, useExpenses, useGroup, usePayments, useSummary } from '../lib/queries';
import type { Expense, Member, Payment } from '../lib/types';

type Edge = { from: string; to: string; amount: number };

/** Loads every page of a group's expenses; analysis needs the whole history. */
function useAllExpenses(groupId: string) {
    const q = useExpenses(groupId, '');
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
    useEffect(() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
    const items = useMemo(() => q.data?.pages.flatMap((p) => p.items).filter((e) => !e.deletedAt) ?? [], [q.data]);
    return { items, loading: q.isLoading || !!hasNextPage };
}

/**
 * Who owes whom before any simplification: each person's share of an expense is
 * owed to its payers in proportion to what they paid, less confirmed payments.
 */
function pairwiseDebts(expenses: Expense[], payments: Payment[]): Edge[] {
    const d = new Map<string, number>();
    const add = (from: string, to: string, amt: number) => {
        if (from === to || !amt) return;
        d.set(`${from}>${to}`, (d.get(`${from}>${to}`) ?? 0) + amt);
    };
    for (const e of expenses) {
        if (!e.amount) continue;
        for (const s of e.shares) for (const p of e.payers) add(s.memberId, p.memberId, (s.amount * p.amount) / e.amount);
    }
    for (const p of payments) if (p.status === 'CONFIRMED') add(p.to.memberId, p.from.memberId, p.amount);

    const edges: Edge[] = [];
    const seen = new Set<string>();
    for (const key of d.keys()) {
        const [a, b] = key.split('>') as [string, string];
        const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        const net = Math.round((d.get(`${a}>${b}`) ?? 0) - (d.get(`${b}>${a}`) ?? 0));
        if (net > 0) edges.push({ from: a, to: b, amount: net });
        else if (net < 0) edges.push({ from: b, to: a, amount: -net });
    }
    return edges;
}

export default function AnalysisPage() {
    const { data: summary, isLoading } = useSummary();
    const [params, setParams] = useSearchParams();
    const groups = summary?.groups.filter((g) => !g.archived) ?? [];
    const groupId = params.get('group') ?? groups[0]?.id;

    if (isLoading) return <Skeleton className="h-96 rounded-3xl" />;
    if (!groupId) {
        return (
            <Empty icon={<BarChart3 className="h-6 w-6" />} title="Nothing to analyse yet">
                Create a group and add a few expenses to see where the money goes.
            </Empty>
        );
    }

    return (
        <div className="space-y-5">
            <header className="rise">
                <h1 className="font-display text-2xl font-bold md:text-[28px]">Expense analysis</h1>
                <p className="mt-1 text-sm text-muted">Who owes whom, where the money goes and who spends on what.</p>
            </header>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" role="tablist" aria-label="Group">
                {groups.map((g) => (
                    <button
                        key={g.id}
                        role="tab"
                        aria-selected={g.id === groupId}
                        onClick={() => setParams({ group: g.id }, { replace: true })}
                        className={clsx(
                            'flex shrink-0 items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-sm font-semibold transition',
                            g.id === groupId ? 'border-brand bg-brand-soft text-brand-ink' : 'border-border bg-surface hover:border-brand'
                        )}
                    >
                        <span className="h-5 w-5 rounded-full" style={{ background: colorFor(g.id) }} />
                        {g.name}
                    </button>
                ))}
            </div>
            <GroupAnalysis key={groupId} groupId={groupId} />
        </div>
    );
}

function GroupAnalysis({ groupId }: { groupId: string }) {
    const group = useGroup(groupId);
    const balances = useBalances(groupId);
    const payments = usePayments(groupId);
    const { items: expenses, loading } = useAllExpenses(groupId);

    if (group.isLoading || balances.isLoading || loading) {
        return (
            <div className="grid gap-4 lg:grid-cols-2">
                <Skeleton className="h-28 rounded-2xl lg:col-span-2" />
                <Skeleton className="h-80 rounded-2xl" />
                <Skeleton className="h-80 rounded-2xl" />
            </div>
        );
    }
    if (group.error || !group.data || !balances.data) {
        return <Empty title="Couldn't load this group">{(group.error as Error | null)?.message}</Empty>;
    }

    const g = group.data;
    const currency = g.currency;
    const me = g.me.memberId;
    const total = expenses.reduce((s, e) => s + e.amount, 0);
    const myShare = expenses.reduce((s, e) => s + (e.shares.find((x) => x.memberId === me)?.amount ?? 0), 0);
    const myBalance = balances.data.balances.find((b) => b.memberId === me)?.amount ?? 0;

    return (
        <div className="space-y-4">
            <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi label="Group spend" value={money(total, currency)} />
                <Kpi label="Your share" value={money(myShare, currency)} />
                <Kpi
                    label={myBalance >= 0 ? 'You get back' : 'You owe'}
                    value={myBalance === 0 ? 'Settled' : money(myBalance, currency)}
                    tone={myBalance > 0 ? 'owed' : myBalance < 0 ? 'owe' : undefined}
                />
                <Kpi label="Expenses" value={String(expenses.length)} />
            </div>

            {expenses.length === 0 ? (
                <Card>
                    <Empty title="No expenses in this group yet">
                        <Link to={`/groups/${groupId}/expenses/new`} className="font-semibold text-brand">
                            Add the first one
                        </Link>
                    </Empty>
                </Card>
            ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                    <DebtGraph
                        members={g.members}
                        me={me}
                        currency={currency}
                        simplified={balances.data.plan.map((p) => ({ from: p.fromMemberId, to: p.toMemberId, amount: p.amount }))}
                        all={pairwiseDebts(expenses, payments.data ?? [])}
                    />
                    <CategoryDonut expenses={expenses} currency={currency} />
                    <PersonCategories expenses={expenses} members={g.members} currency={currency} />
                    <MonthlySpend expenses={expenses} currency={currency} />
                </div>
            )}
        </div>
    );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'owed' | 'owe' }) {
    return (
        <div className="lift rounded-2xl border border-border bg-surface px-4 py-3.5">
            <p className="text-xs text-muted">{label}</p>
            <p className={clsx('mt-1 font-display text-xl font-bold tabular', tone === 'owed' && 'text-owed', tone === 'owe' && 'text-owe')}>{value}</p>
        </div>
    );
}

function ChartCard({ title, info, action, children, className }: { title: string; info: string; action?: ReactNode; children: ReactNode; className?: string }) {
    return (
        <Card className={clsx('flex flex-col p-5', className)}>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-semibold">{title}</h2>
                {action}
            </div>
            <div className="flex-1">{children}</div>
            <p className="mt-3 min-h-10 rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-muted" aria-live="polite">
                {info}
            </p>
        </Card>
    );
}

/* ---------- Debt graph ---------- */

const W = 420;
const H = 300;

function DebtGraph({ members, me, currency, simplified, all }: { members: Member[]; me: string; currency: string; simplified: Edge[]; all: Edge[] }) {
    const [mode, setMode] = useState<'simple' | 'all'>('simple');
    const [hover, setHover] = useState<string | null>(null);
    const people = useMemo(() => members.filter((m) => !m.leftAt || m.balance !== 0), [members]);
    const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
    const svg = useRef<SVGSVGElement>(null);
    const drag = useRef<string | null>(null);

    // Lay people out on a circle; dragged positions are kept.
    const at = (id: string, i: number) => {
        if (pos[id]) return pos[id];
        const a = (i / people.length) * Math.PI * 2 - Math.PI / 2;
        return { x: W / 2 + Math.cos(a) * 115, y: H / 2 + Math.sin(a) * 105 };
    };
    const points = Object.fromEntries(people.map((m, i) => [m.id, at(m.id, i)]));
    const edges = (mode === 'simple' ? simplified : all).filter((e) => points[e.from] && points[e.to]);
    const max = Math.max(1, ...edges.map((e) => e.amount));
    const name = (id: string) => (id === me ? 'You' : (members.find((m) => m.id === id)?.name ?? 'Someone'));

    const move = (e: ReactPointerEvent<SVGSVGElement>) => {
        if (!drag.current || !svg.current) return;
        const r = svg.current.getBoundingClientRect();
        const x = Math.min(W - 24, Math.max(24, ((e.clientX - r.left) / r.width) * W));
        const y = Math.min(H - 24, Math.max(24, ((e.clientY - r.top) / r.height) * H));
        setPos((p) => ({ ...p, [drag.current!]: { x, y } }));
    };

    let info = `${edges.length} ${edges.length === 1 ? 'payment' : 'payments'} ${mode === 'simple' ? 'settle everyone' : 'between pairs before simplifying'}. Drag people to rearrange.`;
    if (edges.length === 0) info = 'Everyone is settled up.';
    if (hover?.includes('>')) {
        const e = edges.find((x) => `${x.from}>${x.to}` === hover);
        if (e) info = `${name(e.from)} ${e.from === me ? 'owe' : 'owes'} ${name(e.to)} ${money(e.amount, currency)}`;
    } else if (hover) {
        const out = edges.filter((e) => e.from === hover).reduce((s, e) => s + e.amount, 0);
        const inc = edges.filter((e) => e.to === hover).reduce((s, e) => s + e.amount, 0);
        info = `${name(hover)}: ${out ? `pays ${money(out, currency)}` : 'pays nothing'}, ${inc ? `gets ${money(inc, currency)}` : 'gets nothing'}`;
    }

    return (
        <ChartCard
            title="Who owes whom"
            info={info}
            className="lg:col-span-2"
            action={
                <Segmented
                    label="Debt view"
                    value={mode}
                    onChange={setMode}
                    options={[
                        { value: 'simple', label: 'Simplified' },
                        { value: 'all', label: 'All debts' }
                    ]}
                />
            }
        >
            <svg
                ref={svg}
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full touch-none select-none"
                onPointerMove={move}
                onPointerUp={() => (drag.current = null)}
                onPointerLeave={() => (drag.current = null)}
                role="img"
                aria-label="Debt graph"
            >
                <defs>
                    <marker id="fs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse">
                        <path d="M0 0L10 5L0 10z" style={{ fill: 'var(--color-brand)' }} />
                    </marker>
                </defs>
                {edges.map((e) => {
                    const a = points[e.from]!;
                    const b = points[e.to]!;
                    const dx = b.x - a.x;
                    const dy = b.y - a.y;
                    const len = Math.hypot(dx, dy) || 1;
                    const ux = dx / len;
                    const uy = dy / len;
                    // Curve slightly so two-way pairs don't overlap; stop at the node's edge.
                    const sx = a.x + ux * 24;
                    const sy = a.y + uy * 24;
                    const ex = b.x - ux * 28;
                    const ey = b.y - uy * 28;
                    const cx = (sx + ex) / 2 - uy * 22;
                    const cy = (sy + ey) / 2 + ux * 22;
                    const id = `${e.from}>${e.to}`;
                    const active = hover === id || hover === e.from || hover === e.to;
                    return (
                        <g key={id} onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover(null)} className="draw-in cursor-pointer">
                            <path d={`M${sx} ${sy}Q${cx} ${cy} ${ex} ${ey}`} fill="none" stroke="transparent" strokeWidth={14} />
                            <path
                                d={`M${sx} ${sy}Q${cx} ${cy} ${ex} ${ey}`}
                                fill="none"
                                markerEnd="url(#fs-arrow)"
                                style={{
                                    stroke: 'var(--color-brand)',
                                    strokeWidth: 1.5 + (e.amount / max) * 3.5,
                                    opacity: hover && !active ? 0.15 : 0.85,
                                    transition: 'opacity .2s'
                                }}
                            />
                        </g>
                    );
                })}
                {people.map((m) => {
                    const p = points[m.id]!;
                    const dim = hover && hover !== m.id && !hover.split('>').includes(m.id);
                    return (
                        <g
                            key={m.id}
                            transform={`translate(${p.x} ${p.y})`}
                            className="cursor-grab active:cursor-grabbing"
                            style={{ opacity: dim ? 0.35 : 1, transition: 'opacity .2s' }}
                            onPointerDown={(e) => {
                                drag.current = m.id;
                                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                            }}
                            onPointerEnter={() => setHover(m.id)}
                            onPointerLeave={() => setHover(null)}
                        >
                            <g className="pop-in">
                                <circle r={22} style={{ fill: colorFor(m.id), stroke: m.id === me ? 'var(--color-fg)' : 'var(--color-surface)', strokeWidth: 3 }} />
                                <text textAnchor="middle" dy="0.35em" style={{ fill: '#0b0d12', fontSize: 13, fontWeight: 700 }}>
                                    {initials(m.name)}
                                </text>
                                <text textAnchor="middle" y={38} style={{ fill: 'var(--color-muted)', fontSize: 11 }}>
                                    {m.id === me ? 'You' : m.name.split(' ')[0]}
                                </text>
                            </g>
                        </g>
                    );
                })}
            </svg>
        </ChartCard>
    );
}

/* ---------- Category donut ---------- */

function byCategory(expenses: Expense[]) {
    const totals = new Map<string, number>();
    for (const e of expenses) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

const catColor = (key: string) => CHART_COLORS[Math.max(0, Object.keys(CATEGORIES).indexOf(key)) % CHART_COLORS.length]!;
const catLabel = (key: string) => (CATEGORIES[key] ?? CATEGORIES.OTHER!).label;

function CategoryDonut({ expenses, currency }: { expenses: Expense[]; currency: string }) {
    const [hover, setHover] = useState<string | null>(null);
    const cats = byCategory(expenses);
    const total = cats.reduce((s, [, v]) => s + v, 0) || 1;
    let acc = 0;
    const stops = cats.map(([k, v]) => {
        const from = (acc / total) * 360;
        acc += v;
        return `${catColor(k)} ${from}deg ${(acc / total) * 360}deg`;
    });
    const top = cats[0];
    const h = cats.find(([k]) => k === hover);
    const info = h
        ? `${catLabel(h[0])}: ${money(h[1], currency)}, ${Math.round((h[1] / total) * 100)}% of spending`
        : top
          ? `Most goes on ${catLabel(top[0]).toLowerCase()}: ${Math.round((top[1] / total) * 100)}% of spending.`
          : '';

    return (
        <ChartCard title="Where the money goes" info={info}>
            <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col 2xl:flex-row">
                <div className="relative h-44 w-44 shrink-0">
                    <div className="donut-sweep h-full w-full rounded-full" style={{ background: `conic-gradient(${stops.join(',')})` }} />
                    <div className="absolute inset-7 flex flex-col items-center justify-center rounded-full bg-surface text-center">
                        <span className="text-xs text-muted">{h ? catLabel(h[0]) : 'Total'}</span>
                        <span className="font-display text-lg font-bold tabular">{money(h ? h[1] : total, currency)}</span>
                    </div>
                </div>
                <ul className="w-full space-y-1 text-sm">
                    {cats.map(([k, v]) => (
                        <li
                            key={k}
                            onPointerEnter={() => setHover(k)}
                            onPointerLeave={() => setHover(null)}
                            className={clsx('flex items-center gap-2 rounded-lg px-2 py-1 transition', hover === k && 'bg-surface-2', hover && hover !== k && 'opacity-50')}
                        >
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: catColor(k) }} />
                            <span className="flex-1 truncate">{catLabel(k)}</span>
                            <span className="text-muted tabular">{Math.round((v / total) * 100)}%</span>
                        </li>
                    ))}
                </ul>
            </div>
        </ChartCard>
    );
}

/* ---------- Spend per person by category ---------- */

function PersonCategories({ expenses, members, currency }: { expenses: Expense[]; members: Member[]; currency: string }) {
    const [hover, setHover] = useState<{ member: string; cat: string } | null>(null);
    const rows = useMemo(() => {
        const per = new Map<string, Map<string, number>>();
        for (const e of expenses)
            for (const s of e.shares) {
                const m = per.get(s.memberId) ?? new Map<string, number>();
                m.set(e.category, (m.get(e.category) ?? 0) + s.amount);
                per.set(s.memberId, m);
            }
        return members
            .map((m) => {
                const cats = [...(per.get(m.id) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
                return { member: m, cats, total: cats.reduce((s, [, v]) => s + v, 0) };
            })
            .filter((r) => r.total > 0)
            .sort((a, b) => b.total - a.total);
    }, [expenses, members]);
    const max = Math.max(1, ...rows.map((r) => r.total));
    const hr = hover && rows.find((r) => r.member.id === hover.member);
    const hv = hr?.cats.find(([k]) => k === hover?.cat);
    const info = hr && hv ? `${hr.member.name}: ${money(hv[1], currency)} on ${catLabel(hv[0]).toLowerCase()}, of ${money(hr.total, currency)} in total` : 'Each person’s share of the spending, split by category. Hover a segment for details.';

    return (
        <ChartCard title="Who spends on what" info={info}>
            <ul className="space-y-3">
                {rows.map((r, i) => (
                    <li key={r.member.id}>
                        <div className="mb-1 flex justify-between text-sm">
                            <span className="font-medium">{r.member.name}</span>
                            <span className="text-muted tabular">{money(r.total, currency)}</span>
                        </div>
                        <div className="h-3 rounded-full bg-surface-2">
                            <div className="grow-x flex h-full overflow-hidden rounded-full" style={{ width: `${(r.total / max) * 100}%`, animationDelay: `${i * 0.07}s` }}>
                                {r.cats.map(([k, v]) => (
                                    <span
                                        key={k}
                                        onPointerEnter={() => setHover({ member: r.member.id, cat: k })}
                                        onPointerLeave={() => setHover(null)}
                                        className="h-full transition-opacity"
                                        style={{ flex: v, background: catColor(k), opacity: hover && (hover.member !== r.member.id || hover.cat !== k) ? 0.35 : 1 }}
                                    />
                                ))}
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </ChartCard>
    );
}

/* ---------- Monthly spend ---------- */

function MonthlySpend({ expenses, currency }: { expenses: Expense[]; currency: string }) {
    const [hover, setHover] = useState<number | null>(null);
    const months = useMemo(() => {
        const m = new Map<string, { label: string; total: number; count: number }>();
        for (const e of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
            const key = e.date.slice(0, 7);
            const cur = m.get(key) ?? { label: monthLabel(e.date), total: 0, count: 0 };
            cur.total += e.amount;
            cur.count += 1;
            m.set(key, cur);
        }
        return [...m.values()].slice(-8);
    }, [expenses]);
    const max = Math.max(1, ...months.map((m) => m.total));
    const h = hover !== null ? months[hover] : undefined;
    const avg = months.reduce((s, m) => s + m.total, 0) / (months.length || 1);
    const info = h ? `${h.label}: ${money(h.total, currency)} across ${h.count} ${h.count === 1 ? 'expense' : 'expenses'}` : `About ${money(Math.round(avg), currency)} a month.`;

    return (
        <ChartCard title="Spending by month" info={info} className="lg:col-span-2">
            <div className="flex h-48 items-end gap-2">
                {months.map((m, i) => (
                    <div key={m.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                        <div
                            className="grow-y w-full max-w-12 rounded-t-lg transition-opacity"
                            style={{ height: `${Math.max(3, (m.total / max) * 100)}%`, background: 'var(--color-brand)', opacity: hover !== null && hover !== i ? 0.35 : 1, animationDelay: `${i * 0.06}s` }}
                        />
                        <span className="w-full truncate text-center text-[11px] text-muted">{m.label.slice(0, 3)}</span>
                    </div>
                ))}
            </div>
        </ChartCard>
    );
}
