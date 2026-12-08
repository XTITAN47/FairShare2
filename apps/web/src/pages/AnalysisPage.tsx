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
                        simplified={balances.data.plan.map((p) => ({
                            from: p.fromMemberId,
                            to: p.toMemberId,
                            amount: p.amount
                        }))}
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
        <Card className={clsx('flex min-w-0 flex-col p-5', className)}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h2 className="font-semibold whitespace-nowrap">{title}</h2>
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

const NODE_R = 26;

/** Point and direction on a quadratic curve at t. */
function onCurve(s: Pt, c: Pt, e: Pt, t: number) {
    const u = 1 - t;
    return {
        x: u * u * s.x + 2 * u * t * c.x + t * t * e.x,
        y: u * u * s.y + 2 * u * t * c.y + t * t * e.y,
        dx: 2 * u * (c.x - s.x) + 2 * t * (e.x - c.x),
        dy: 2 * u * (c.y - s.y) + 2 * t * (e.y - c.y)
    };
}
type Pt = { x: number; y: number };

// A soft outline in the card colour so labels stay readable where a line passes behind them.
const halo = {
    paintOrder: 'stroke',
    stroke: 'var(--color-surface)',
    strokeWidth: 4,
    strokeLinejoin: 'round'
} as const;

function DebtGraph({ members, me, currency, simplified, all }: { members: Member[]; me: string; currency: string; simplified: Edge[]; all: Edge[] }) {
    const [mode, setMode] = useState<'simple' | 'all'>('simple');
    const [hover, setHover] = useState<string | null>(null);
    const people = useMemo(() => members.filter((m) => !m.leftAt || m.balance !== 0), [members]);
    // Dragged positions are kept as fractions of the canvas so they survive a resize.
    const [pos, setPos] = useState<Record<string, Pt>>({});
    const [dragging, setDragging] = useState<string | null>(null);
    const svg = useRef<SVGSVGElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const [W, setW] = useState(0);

    // Draw at the real pixel size so text and strokes stay crisp and never balloon on wide screens.
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        const ro = new ResizeObserver(([entry]) => setW(Math.round(entry!.contentRect.width)));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // Narrow screens get a taller canvas so people are not squeezed together.
    const H = Math.round(W < 520 ? 380 : Math.min(400, Math.max(300, W * 0.5)));
    // Smaller people and a wider spread on phones.
    const narrow = W < 520;
    const touch = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
    const R = narrow ? 21 : NODE_R;
    const pad = R + 18;

    const home = (i: number): Pt => {
        if (people.length === 1) return { x: 0.5, y: 0.45 };
        const a = (i / people.length) * Math.PI * 2 - Math.PI / 2 + (people.length === 2 ? Math.PI / 2 : 0);
        return { x: 0.5 + Math.cos(a) * (narrow ? 0.36 : 0.3), y: 0.46 + Math.sin(a) * (narrow ? 0.34 : 0.32) };
    };
    const points: Record<string, Pt> = Object.fromEntries(
        people.map((m, i) => {
            const f = pos[m.id] ?? home(i);
            return [
                m.id,
                {
                    x: Math.min(W - pad, Math.max(pad, f.x * W)),
                    y: Math.min(H - pad - 14, Math.max(pad, f.y * H))
                }
            ];
        })
    );
    const edges = (mode === 'simple' ? simplified : all).filter((e) => points[e.from] && points[e.to]).sort((a, b) => a.amount - b.amount);
    const max = Math.max(1, ...edges.map((e) => e.amount));
    const name = (id: string) => (id === me ? 'You' : (members.find((m) => m.id === id)?.name ?? 'Someone'));
    const taken: (Pt & { w: number })[] = [];
    const labels: ReactNode[] = [];
    const first = (id: string) => (id === me ? 'You' : name(id).split(' ')[0]!);

    const move = (e: ReactPointerEvent<SVGSVGElement>) => {
        if (!dragging || !svg.current) return;
        const r = svg.current.getBoundingClientRect();
        setPos((p) => ({
            ...p,
            [dragging]: {
                x: (e.clientX - r.left) / r.width,
                y: (e.clientY - r.top) / r.height
            }
        }));
    };
    const stop = () => setDragging(null);

    let info = `${edges.length} ${edges.length === 1 ? 'payment' : 'payments'} ${mode === 'simple' ? 'settle the whole group' : 'between pairs before simplifying'}. ${touch ? 'Tap' : 'Hover'} for details, drag people to rearrange.`;
    if (edges.length === 0) info = 'Everyone is settled up. Nothing to pay.';
    if (mode === 'all' && edges.length > simplified.length && !hover) info += ` Simplified, it takes ${simplified.length}.`;
    if (hover?.includes('>')) {
        const e = edges.find((x) => `${x.from}>${x.to}` === hover);
        if (e) info = `${name(e.from)} ${e.from === me ? 'pay' : 'pays'} ${name(e.to)} ${money(e.amount, currency)}`;
    } else if (hover) {
        const out = edges.filter((e) => e.from === hover).reduce((s, e) => s + e.amount, 0);
        const inc = edges.filter((e) => e.to === hover).reduce((s, e) => s + e.amount, 0);
        info =
            !out && !inc
                ? `${name(hover)} ${hover === me ? 'are' : 'is'} settled up`
                : `${name(hover)}: ${out ? `pays ${money(out, currency)}` : 'pays nothing'} · ${inc ? `gets ${money(inc, currency)}` : 'gets nothing'}`;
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
            {/* The box takes its width from the card; the drawing is positioned inside it so it can never push the card wider. */}
            <div ref={box} className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-border bg-surface-2/40" style={{ height: H }}>
                <svg
                    ref={svg}
                    width={W}
                    height={H}
                    viewBox={`0 0 ${W} ${H}`}
                    className={clsx('absolute top-0 left-0 block touch-none select-none', dragging && 'cursor-grabbing')}
                    onPointerMove={move}
                    onPointerUp={stop}
                    onPointerCancel={stop}
                    role="img"
                    aria-label={`Debt graph. ${info}`}
                >
                    <defs>
                        <pattern id="fs-dots" width="22" height="22" patternUnits="userSpaceOnUse">
                            <circle cx="1.5" cy="1.5" r="1.1" style={{ fill: 'var(--color-border)' }} />
                        </pattern>
                        <filter id="fs-shadow" x="-50%" y="-50%" width="200%" height="200%">
                            <feDropShadow dx="0" dy="3" stdDeviation="4" floodOpacity="0.22" />
                        </filter>
                    </defs>
                    <rect width={W} height={H} fill="url(#fs-dots)" />

                    {edges.map((e, i) => {
                        const a = points[e.from]!;
                        const b = points[e.to]!;
                        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                        const ux = (b.x - a.x) / len;
                        const uy = (b.y - a.y) / len;
                        const bend = Math.min(48, len * 0.14);
                        const c = {
                            x: (a.x + b.x) / 2 - uy * bend,
                            y: (a.y + b.y) / 2 + ux * bend
                        };
                        // Start and finish just outside each node, along the curve.
                        const toC = (p: Pt) => {
                            const l = Math.hypot(c.x - p.x, c.y - p.y) || 1;
                            return { x: (c.x - p.x) / l, y: (c.y - p.y) / l };
                        };
                        const d0 = toC(a);
                        const d1 = toC(b);
                        // Keep clear of the ring, and of the name and amount printed under each node.
                        const clear = (d: Pt) => R + 8 + Math.max(0, d.y) * 44;
                        const s = { x: a.x + d0.x * clear(d0), y: a.y + d0.y * clear(d0) };
                        const tip = {
                            x: b.x + d1.x * clear(d1),
                            y: b.y + d1.y * clear(d1)
                        };
                        const w = 2 + (e.amount / max) * 4;
                        const head = 9 + w * 1.4;
                        const end = onCurve(s, c, tip, 1);
                        const dl = Math.hypot(end.dx, end.dy) || 1;
                        const hx = end.dx / dl;
                        const hy = end.dy / dl;
                        const base = { x: tip.x - hx * head, y: tip.y - hy * head };
                        const path = `M${s.x} ${s.y}Q${c.x} ${c.y} ${base.x} ${base.y}`;
                        const label = money(e.amount, currency);
                        const lw = label.length * 7 + 18;
                        // Slide the amount along its line until it clears other amounts and people.
                        const hits = (q: Pt) =>
                            taken.some((t) => Math.abs(t.x - q.x) < (t.w + lw) / 2 + 4 && Math.abs(t.y - q.y) < 28) ||
                            people.some((m) => {
                                const n = points[m.id]!;
                                return Math.abs(n.x - q.x) < lw / 2 + R + 4 && q.y > n.y - R - 16 && q.y < n.y + R + 50;
                            });
                        const mid = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8].map((t) => onCurve(s, c, tip, t)).find((q) => !hits(q)) ?? onCurve(s, c, tip, 0.5);
                        taken.push({ x: mid.x, y: mid.y, w: lw });
                        const id = `${e.from}>${e.to}`;
                        const on = hover === id || hover === e.from || hover === e.to;
                        const dim = !!hover && !on;
                        const mine = e.from === me || e.to === me;
                        const colour = mine ? 'var(--color-brand)' : 'var(--color-subtle)';
                        labels.push(
                            <g
                                key={id}
                                onPointerEnter={() => setHover(id)}
                                onPointerLeave={() => setHover(null)}
                                transform={`translate(${mid.x} ${mid.y})`}
                                className="pop-in cursor-pointer"
                                style={{
                                    animationDelay: `${0.35 + i * 0.08}s`,
                                    opacity: dim ? 0.12 : 1,
                                    transition: 'opacity .2s'
                                }}
                            >
                                <rect
                                    x={-lw / 2}
                                    y={-12}
                                    width={lw}
                                    height={24}
                                    rx={12}
                                    style={{
                                        fill: 'var(--color-surface)',
                                        stroke: on ? colour : 'var(--color-border)',
                                        strokeWidth: 1.5
                                    }}
                                    filter="url(#fs-shadow)"
                                />
                                <text
                                    textAnchor="middle"
                                    dy="0.35em"
                                    className="tabular"
                                    style={{
                                        fill: 'var(--color-fg)',
                                        fontSize: 12,
                                        fontWeight: 700
                                    }}
                                >
                                    {label}
                                </text>
                            </g>
                        );
                        return (
                            <g
                                key={id}
                                onPointerEnter={() => setHover(id)}
                                onPointerLeave={() => setHover(null)}
                                className="draw-in cursor-pointer"
                                style={{
                                    opacity: dim ? 0.12 : 1,
                                    transition: 'opacity .2s',
                                    animationDelay: `${i * 0.08}s`
                                }}
                            >
                                <path d={path} fill="none" stroke="transparent" strokeWidth={18} />
                                <path
                                    d={path}
                                    fill="none"
                                    strokeLinecap="round"
                                    style={{
                                        stroke: colour,
                                        strokeWidth: on ? w + 1.5 : w,
                                        opacity: on ? 1 : 0.75,
                                        transition: 'stroke-width .2s, opacity .2s'
                                    }}
                                />
                                {/* Moving dots show which way the money goes. */}
                                <path
                                    d={path}
                                    fill="none"
                                    strokeLinecap="round"
                                    className="debt-flow"
                                    style={{
                                        stroke: 'var(--color-surface)',
                                        strokeWidth: Math.max(1.5, w / 2.5),
                                        strokeDasharray: '0.5 14',
                                        opacity: 0.85
                                    }}
                                />
                                <path
                                    d={`M${tip.x} ${tip.y}L${base.x - hy * head * 0.55} ${base.y + hx * head * 0.55}Q${base.x + hx * 2} ${base.y + hy * 2} ${base.x + hy * head * 0.55} ${base.y - hx * head * 0.55}Z`}
                                    strokeLinejoin="round"
                                    style={{ fill: colour, stroke: colour, strokeWidth: 2 }}
                                />
                            </g>
                        );
                    })}
                    {labels}

                    {people.map((m, i) => {
                        const p = points[m.id]!;
                        const on = hover === m.id;
                        const dim = !!hover && !on && !hover.split('>').includes(m.id);
                        const bal = m.balance;
                        const tone = bal > 0 ? 'var(--color-owed)' : bal < 0 ? 'var(--color-owe)' : 'var(--color-border)';
                        return (
                            <g
                                key={m.id}
                                transform={`translate(${p.x} ${p.y})`}
                                tabIndex={0}
                                role="button"
                                aria-label={`${name(m.id)}, ${bal === 0 ? 'settled' : bal > 0 ? `gets back ${money(bal, currency)}` : `owes ${money(bal, currency)}`}`}
                                className={clsx('outline-none', dragging === m.id ? 'cursor-grabbing' : 'cursor-grab')}
                                style={{ opacity: dim ? 0.3 : 1, transition: 'opacity .2s' }}
                                onPointerDown={(e) => {
                                    setDragging(m.id);
                                    svg.current?.setPointerCapture(e.pointerId);
                                }}
                                onPointerEnter={() => setHover(m.id)}
                                onPointerLeave={() => setHover(null)}
                                onFocus={() => setHover(m.id)}
                                onBlur={() => setHover(null)}
                            >
                                <g className="pop-in" style={{ animationDelay: `${i * 0.06}s` }}>
                                    <g
                                        style={{
                                            transform: `scale(${on || dragging === m.id ? 1.08 : 1})`,
                                            transition: 'transform .2s'
                                        }}
                                    >
                                        {/* Balance ring: green if owed, amber if owing. */}
                                        <circle
                                            r={R + 5}
                                            style={{
                                                fill: 'var(--color-surface)',
                                                stroke: tone,
                                                strokeWidth: 3
                                            }}
                                            filter="url(#fs-shadow)"
                                        />
                                        {m.id === me && (
                                            <circle
                                                r={R + 10}
                                                style={{
                                                    fill: 'none',
                                                    stroke: 'var(--color-brand)',
                                                    strokeWidth: 1.5,
                                                    strokeDasharray: '3 4'
                                                }}
                                            />
                                        )}
                                        <circle
                                            r={R}
                                            style={{
                                                fill: colorFor(m.id),
                                                opacity: bal === 0 ? 0.55 : 1
                                            }}
                                        />
                                        <text
                                            textAnchor="middle"
                                            dy="0.35em"
                                            style={{
                                                fill: '#0b0d12',
                                                fontSize: 14,
                                                fontWeight: 800,
                                                letterSpacing: 0.3
                                            }}
                                        >
                                            {initials(m.name)}
                                        </text>
                                    </g>
                                    <text
                                        textAnchor="middle"
                                        y={R + 22}
                                        style={{
                                            fill: 'var(--color-fg)',
                                            fontSize: 13,
                                            fontWeight: 600,
                                            ...halo
                                        }}
                                    >
                                        {first(m.id)}
                                    </text>
                                    <text
                                        textAnchor="middle"
                                        y={R + 37}
                                        className="tabular"
                                        style={{
                                            fill: bal === 0 ? 'var(--color-subtle)' : tone,
                                            fontSize: 11.5,
                                            fontWeight: 600,
                                            ...halo
                                        }}
                                    >
                                        {bal === 0 ? 'settled' : `${bal > 0 ? '+' : '−'}${money(bal, currency)}`}
                                    </text>
                                </g>
                            </g>
                        );
                    })}
                </svg>
                {Object.keys(pos).length > 0 && (
                    <button
                        onClick={() => setPos({})}
                        className="absolute top-3 right-3 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted transition hover:border-brand hover:text-fg"
                    >
                        Reset layout
                    </button>
                )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                <span className="inline-flex items-center gap-1.5">
                    <svg width="22" height="8" aria-hidden>
                        <path d="M1 4H15" style={{ stroke: 'var(--color-brand)', strokeWidth: 2.5 }} strokeLinecap="round" />
                        <path d="M14 0L21 4L14 8Z" style={{ fill: 'var(--color-brand)' }} />
                    </svg>
                    pays
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-owed" /> gets back
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-owe" /> owes
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border border-dashed border-brand" /> you
                </span>
                <span className="ml-auto hidden sm:inline">Thicker line, bigger amount</span>
            </div>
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
    const info =
        hr && hv
            ? `${hr.member.name}: ${money(hv[1], currency)} on ${catLabel(hv[0]).toLowerCase()}, of ${money(hr.total, currency)} in total`
            : 'Each person’s share of the spending, split by category. Hover a segment for details.';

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
                            <div
                                className="grow-x flex h-full overflow-hidden rounded-full"
                                style={{
                                    width: `${(r.total / max) * 100}%`,
                                    animationDelay: `${i * 0.07}s`
                                }}
                            >
                                {r.cats.map(([k, v]) => (
                                    <span
                                        key={k}
                                        onPointerEnter={() => setHover({ member: r.member.id, cat: k })}
                                        onPointerLeave={() => setHover(null)}
                                        className="h-full transition-opacity"
                                        style={{
                                            flex: v,
                                            background: catColor(k),
                                            opacity: hover && (hover.member !== r.member.id || hover.cat !== k) ? 0.35 : 1
                                        }}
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
            const cur = m.get(key) ?? {
                label: monthLabel(e.date),
                total: 0,
                count: 0
            };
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
                            style={{
                                height: `${Math.max(3, (m.total / max) * 100)}%`,
                                background: 'var(--color-brand)',
                                opacity: hover !== null && hover !== i ? 0.35 : 1,
                                animationDelay: `${i * 0.06}s`
                            }}
                        />
                        <span className="w-full truncate text-center text-[11px] text-muted">{m.label.slice(0, 3)}</span>
                    </div>
                ))}
            </div>
        </ChartCard>
    );
}
