import { buildUpiLink } from '@fairshare/shared/upi';
import { useMutation } from '@tanstack/react-query';
import { Smartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Segmented } from '../../components/ui/misc';
import { errorMessage } from '../../lib/api';
import { getPlatform } from '../../lib/platform';
import { amountInput, money, parseAmount } from '../../lib/format';
import { paymentApi, useInvalidateGroup } from '../../lib/queries';
import type { GroupContext } from '../../pages/GroupPage';

export interface SettleDraft {
    fromMemberId: string;
    toMemberId: string;
    amount: number;
}

type Method = 'UPI' | 'CASH' | 'BANK' | 'OTHER';

/**
 * Record a repayment. When you're the one paying and the receiver has a UPI ID, the
 * app opens your UPI app with the amount filled in, then records the payment; the
 * receiver confirms it on their side.
 */
export function SettleDialog({ ctx, draft, onClose }: { ctx: GroupContext; draft: SettleDraft; onClose: () => void }) {
    const { group, me, memberName } = ctx;
    const [from, setFrom] = useState(draft.fromMemberId);
    const [to, setTo] = useState(draft.toMemberId);
    const [amountText, setAmountText] = useState(draft.amount ? amountInput(draft.amount) : '');
    const [method, setMethod] = useState<Method>('UPI');
    const [error, setError] = useState<string | null>(null);
    const invalidate = useInvalidateGroup();

    const active = group.members.filter((m) => !m.leftAt || m.balance !== 0);
    const receiver = group.members.find((m) => m.id === to);
    const amount = parseAmount(amountText);
    const iAmPaying = from === me.id;
    const upiLink =
        iAmPaying && receiver?.upiId && amount && group.currency === 'INR'
            ? buildUpiLink({ upiId: receiver.upiId, name: receiver.name, amount, note: `FairShare · ${group.name}` })
            : null;

    const record = useMutation({
        mutationFn: () => paymentApi.create(group.id, { fromMemberId: from, toMemberId: to, amount: amount!, method }),
        onSuccess: (p) => {
            void invalidate(group.id);
            toast.success(p.status === 'PENDING' ? `Recorded. ${memberName(to)} will be asked to confirm.` : 'Payment recorded');
            onClose();
        },
        onError: (err) => setError(errorMessage(err))
    });

    function submit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        if (!amount) return setError('Enter an amount');
        if (!to || from === to) return setError('Pick who paid and who received');
        record.mutate();
    }

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()} title="Record a payment" description={amount && to ? `${memberName(from)} → ${memberName(to)} · ${money(amount, group.currency)}` : undefined}>
            <form onSubmit={submit} className="space-y-4 pt-1">
                <div className="grid grid-cols-2 gap-3">
                    <Field label="From">
                        {(p) => (
                            <Select {...p} value={from} onChange={(e) => setFrom(e.target.value)}>
                                {active.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {memberName(m.id)}
                                    </option>
                                ))}
                            </Select>
                        )}
                    </Field>
                    <Field label="To">
                        {(p) => (
                            <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>
                                <option value="">Choose…</option>
                                {active
                                    .filter((m) => m.id !== from)
                                    .map((m) => (
                                        <option key={m.id} value={m.id}>
                                            {memberName(m.id)}
                                        </option>
                                    ))}
                            </Select>
                        )}
                    </Field>
                </div>
                <Field label="Amount">
                    {(p) => <Input {...p} inputMode="decimal" className="text-lg font-semibold tabular" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.00" />}
                </Field>
                <div>
                    <p className="mb-1.5 text-sm font-medium">How</p>
                    <Segmented<Method>
                        label="Payment method"
                        value={method}
                        onChange={setMethod}
                        options={[
                            { value: 'UPI', label: 'UPI' },
                            { value: 'CASH', label: 'Cash' },
                            { value: 'BANK', label: 'Bank' },
                            { value: 'OTHER', label: 'Other' }
                        ]}
                    />
                </div>

                {method === 'UPI' && iAmPaying && receiver && !receiver.upiId && (
                    <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-sm text-warn">{receiver.name} hasn't added a UPI ID yet. Pay them however you like, then record it here.</p>
                )}
                <FormError message={error} />

                {method === 'UPI' && upiLink ? (
                    <div className="space-y-2">
                        <a
                            href={upiLink}
                            onClick={(e) => {
                                // The Android WebView won't follow upi:// links itself; hand them to the UPI app.
                                if (getPlatform() === 'android') {
                                    e.preventDefault();
                                    void import('../../native/android').then((m) => m.openUpi(upiLink));
                                }
                                setTimeout(() => record.mutate(), 400);
                            }}
                            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-brand-fg hover:brightness-110"
                        >
                            <Smartphone className="h-5 w-5" /> Pay {money(amount!, group.currency)} with a UPI app
                        </a>
                        <Button type="submit" variant="ghost" block loading={record.isPending}>
                            I've already paid, just record it
                        </Button>
                    </div>
                ) : (
                    <Button type="submit" block size="lg" loading={record.isPending}>
                        Record payment
                    </Button>
                )}
            </form>
        </Dialog>
    );
}
