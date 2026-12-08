import { EXPENSE_CATEGORIES, type SplitType } from '@fairshare/shared';
import { onlineManager, useMutation } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { FullScreenSpinner } from '../router';
import { Button } from '../components/ui/button';
import { Field, FormError, Input, Select, Textarea } from '../components/ui/field';
import { Avatar, Card, Segmented } from '../components/ui/misc';
import { CATEGORIES } from '../features/categories';
import { draftFromExpense, emptyDraft, evaluate, type ExpenseDraft } from '../features/expense/splitForm';
import { ApiError, errorMessage } from '../lib/api';
import { amountInput, money, toDateInput } from '../lib/format';
import type { CreateExpenseVars } from '../lib/offline';
import { expenseApi, useExpense, useGroup, useInvalidateGroup } from '../lib/queries';

const SPLITS: { value: SplitType; label: string }[] = [
    { value: 'EQUAL', label: 'Equally' },
    { value: 'EXACT', label: 'Amounts' },
    { value: 'PERCENT', label: '%' },
    { value: 'SHARES', label: 'Shares' }
];

export default function ExpenseFormPage() {
    const { groupId = '', expenseId } = useParams();
    const group = useGroup(groupId);
    const existing = useExpense(groupId, expenseId);
    const [draft, setDraft] = useState<ExpenseDraft | null>(null);

    // Initialise once the group (and the expense, when editing) has loaded.
    useEffect(() => {
        if (draft || !group.data || (expenseId && !existing.data)) return;
        const ids = group.data.members.filter((m) => !m.leftAt).map((m) => m.id);
        const today = toDateInput(new Date());
        setDraft(existing.data ? draftFromExpense(existing.data, ids, today) : emptyDraft(ids, group.data.me.memberId, today));
    }, [draft, group.data, existing.data, expenseId]);

    if (!group.data || !draft) return <FullScreenSpinner />;
    return <ExpenseForm groupId={groupId} expenseId={expenseId} version={existing.data?.version} draft={draft} setDraft={setDraft} />;
}

function ExpenseForm({
    groupId,
    expenseId,
    version,
    draft,
    setDraft
}: {
    groupId: string;
    expenseId?: string;
    version?: number;
    draft: ExpenseDraft;
    setDraft: (d: ExpenseDraft) => void;
}) {
    const { data: group } = useGroup(groupId);
    const navigate = useNavigate();
    const invalidate = useInvalidateGroup();
    const [showErrors, setShowErrors] = useState(false);
    const ev = useMemo(() => evaluate(draft), [draft]);
    const currency = group!.currency;
    const names = useMemo(() => new Map(group!.members.map((m) => [m.id, m.id === group!.me.memberId ? 'You' : m.name])), [group]);
    const realName = (id: string) => group!.members.find((m) => m.id === id)?.name ?? '?';
    const close = () => navigate(`/groups/${groupId}`, { replace: true });

    const body = () => ({
        description: draft.description.trim(),
        amount: ev.amount!,
        category: draft.category,
        date: new Date(`${draft.date}T12:00:00`).toISOString(),
        notes: draft.notes.trim() || undefined,
        payers: ev.payers,
        splitType: draft.splitType,
        participants: ev.participants
    });
    // New expenses go through a keyed mutation (see lib/offline) so they can wait out a lost connection.
    const create = useMutation<unknown, Error, CreateExpenseVars>({ mutationKey: ['expense', 'create'] });
    const update = useMutation({
        mutationFn: () => expenseApi.update(groupId, expenseId!, { ...body(), version }),
        onSuccess: () => invalidate(groupId)
    });
    const save = expenseId ? update : create;

    function persist() {
        if (expenseId) {
            update.mutate(undefined, { onSuccess: () => (toast.success('Expense updated'), close()) });
        } else if (!onlineManager.isOnline()) {
            create.mutate({ groupId, body: body() });
            toast.info("You're offline. The expense will be added when you're back online.");
            close();
        } else {
            create.mutate({ groupId, body: body() }, { onSuccess: () => (toast.success('Expense added'), close()) });
        }
    }

    const set = (patch: Partial<ExpenseDraft>) => setDraft({ ...draft, ...patch });
    const setRow = (memberId: string, patch: Partial<ExpenseDraft['rows'][number]>) =>
        set({ rows: draft.rows.map((r) => (r.memberId === memberId ? { ...r, ...patch } : r)) });

    function submit(e: FormEvent) {
        e.preventDefault();
        setShowErrors(true);
        if (!ev.error) persist();
    }

    const shareOf = new Map(ev.shares.map((s) => [s.memberId, s.amount]));
    const stale = save.error instanceof ApiError && save.error.code === 'STALE_VERSION';

    return (
        <div className="min-h-dvh bg-bg">
            <header className="pt-safe sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
                <div className="mx-auto flex max-w-2xl items-center gap-2 px-3 py-2.5">
                    <Button variant="ghost" size="icon" onClick={close} aria-label="Cancel">
                        <X className="h-5 w-5" />
                    </Button>
                    <div className="min-w-0 flex-1">
                        <h1 className="font-display font-bold">{expenseId ? 'Edit expense' : 'Add expense'}</h1>
                        <p className="truncate text-xs text-muted">{group!.name}</p>
                    </div>
                    <Button form="expense-form" type="submit" loading={save.isPending}>
                        Save
                    </Button>
                </div>
            </header>

            <form id="expense-form" onSubmit={submit} className="stagger mx-auto max-w-2xl space-y-5 px-4 py-5 pb-24" noValidate>
                <Card className="space-y-4 p-4">
                    <Field label="Description">
                        {(p) => <Input {...p} autoFocus={!expenseId} placeholder="Dinner at Thalassa" maxLength={200} value={draft.description} onChange={(e) => set({ description: e.target.value })} />}
                    </Field>
                    <Field label={`Amount (${currency})`}>
                        {(p) => (
                            <Input
                                {...p}
                                inputMode="decimal"
                                placeholder="0.00"
                                className="h-16 font-display text-3xl font-bold tabular"
                                value={draft.amountText}
                                onChange={(e) => set({ amountText: e.target.value })}
                            />
                        )}
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Category">
                            {(p) => (
                                <Select {...p} value={draft.category} onChange={(e) => set({ category: e.target.value })}>
                                    {EXPENSE_CATEGORIES.map((c) => (
                                        <option key={c} value={c}>
                                            {CATEGORIES[c]?.label ?? c}
                                        </option>
                                    ))}
                                </Select>
                            )}
                        </Field>
                        <Field label="Date">{(p) => <Input {...p} type="date" value={draft.date} max={toDateInput(new Date())} onChange={(e) => set({ date: e.target.value })} />}</Field>
                    </div>
                </Card>

                <Card className="space-y-3 p-4">
                    <div className="flex items-center justify-between">
                        <h2 className="font-medium">Paid by</h2>
                        <button
                            type="button"
                            className="text-sm text-brand"
                            onClick={() =>
                                set(
                                    draft.payerMode === 'single'
                                        ? { payerMode: 'multi', payerTexts: ev.amount ? { [draft.payerId]: amountInput(ev.amount) } : {} }
                                        : { payerMode: 'single' }
                                )
                            }
                        >
                            {draft.payerMode === 'single' ? 'Several people paid' : 'One person paid'}
                        </button>
                    </div>
                    {draft.payerMode === 'single' ? (
                        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Who paid">
                            {draft.rows.map((r) => (
                                <button
                                    key={r.memberId}
                                    type="button"
                                    role="radio"
                                    aria-checked={draft.payerId === r.memberId}
                                    onClick={() => set({ payerId: r.memberId })}
                                    className={clsx(
                                        'flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm transition',
                                        draft.payerId === r.memberId ? 'border-brand bg-brand-soft text-brand-ink' : 'border-border hover:bg-surface-2'
                                    )}
                                >
                                    <Avatar name={realName(r.memberId)} size="sm" />
                                    {names.get(r.memberId)}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {draft.rows.map((r) => (
                                <li key={r.memberId} className="flex items-center gap-3">
                                    <Avatar name={realName(r.memberId)} size="sm" />
                                    <span className="flex-1 text-sm">{names.get(r.memberId)}</span>
                                    <Input
                                        inputMode="decimal"
                                        className="h-9 w-28 text-right tabular"
                                        placeholder="0"
                                        aria-label={`${names.get(r.memberId)} paid`}
                                        value={draft.payerTexts[r.memberId] ?? ''}
                                        onChange={(e) => set({ payerTexts: { ...draft.payerTexts, [r.memberId]: e.target.value } })}
                                    />
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>

                <Card className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="font-medium">Split</h2>
                        <div className="w-64">
                            <Segmented label="Split type" value={draft.splitType} onChange={(t) => set({ splitType: t, rows: draft.rows.map((r) => ({ ...r, text: t === 'SHARES' ? '1' : '' })) })} options={SPLITS} />
                        </div>
                    </div>
                    <ul className="divide-y divide-border">
                        {draft.rows.map((r) => (
                            <li key={r.memberId} className="flex items-center gap-3 py-2.5">
                                <input
                                    type="checkbox"
                                    className="h-5 w-5 accent-(--color-brand)"
                                    checked={r.included}
                                    onChange={(e) => setRow(r.memberId, { included: e.target.checked })}
                                    aria-label={`Include ${names.get(r.memberId)}`}
                                />
                                <Avatar name={realName(r.memberId)} size="sm" muted={!r.included} />
                                <span className={clsx('flex-1 text-sm', !r.included && 'text-subtle')}>{names.get(r.memberId) ?? 'Former member'}</span>
                                {draft.splitType !== 'EQUAL' && r.included && (
                                    <div className="relative">
                                        <Input
                                            inputMode="decimal"
                                            className="h-9 w-24 pr-7 text-right tabular"
                                            placeholder="0"
                                            aria-label={`${names.get(r.memberId)} ${draft.splitType.toLowerCase()}`}
                                            value={r.text}
                                            onChange={(e) => setRow(r.memberId, { text: e.target.value })}
                                        />
                                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-subtle">
                                            {draft.splitType === 'PERCENT' ? '%' : draft.splitType === 'SHARES' ? '×' : ''}
                                        </span>
                                    </div>
                                )}
                                <span className="w-20 text-right text-sm tabular text-muted">{r.included && shareOf.has(r.memberId) ? money(shareOf.get(r.memberId)!, currency) : '–'}</span>
                            </li>
                        ))}
                    </ul>
                    {ev.remaining !== null && ev.remaining !== 0 && (
                        <p className={clsx('text-sm', ev.remaining > 0 ? 'text-warn' : 'text-owe')}>
                            {draft.splitType === 'PERCENT'
                                ? `${(Math.abs(ev.remaining) / 100).toFixed(2).replace(/\.00$/, '')}% ${ev.remaining > 0 ? 'left' : 'too much'}`
                                : `${money(Math.abs(ev.remaining), currency)} ${ev.remaining > 0 ? 'left to assign' : 'too much'}`}
                        </p>
                    )}
                </Card>

                <Card className="p-4">
                    <Field label="Notes (optional)">{(p) => <Textarea {...p} maxLength={1000} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />}</Field>
                </Card>

                {showErrors && ev.error && <FormError message={ev.error} />}
                {save.error && (
                    <FormError message={stale ? 'Someone else changed this expense while you were editing. Close and open it again to see their changes.' : errorMessage(save.error)} />
                )}
            </form>
        </div>
    );
}
