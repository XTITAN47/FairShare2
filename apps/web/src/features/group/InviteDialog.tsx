import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Link2, RefreshCw, Share2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, FormError, Input } from '../../components/ui/field';
import { Segmented } from '../../components/ui/misc';
import { errorMessage, PUBLIC_URL } from '../../lib/api';
import { groupApi, keys } from '../../lib/queries';
import type { GroupDetail } from '../../lib/types';

export function InviteDialog({ open, onOpenChange, group }: { open: boolean; onOpenChange: (o: boolean) => void; group: GroupDetail }) {
    const [via, setVia] = useState<'email' | 'phone'>('email');
    const [value, setValue] = useState('');
    const [copied, setCopied] = useState(false);
    const qc = useQueryClient();
    const canShare = typeof navigator.share === 'function';
    const link = group.inviteToken ? `${PUBLIC_URL}/join/${group.inviteToken}` : null;

    const invite = useMutation({
        mutationFn: () => groupApi.invite(group.id, via === 'email' ? { email: value.trim() } : { phone: value.trim() }),
        onSuccess: (r) => {
            toast.success(r.registered ? 'Invite sent' : `Invite saved. They'll see it as soon as they sign up with this ${via}.`);
            setValue('');
        }
    });
    const reset = useMutation({
        mutationFn: () => groupApi.resetLink(group.id),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: keys.group(group.id) });
            toast('Old link turned off. Share the new one.');
        },
        onError: (err) => toast.error(errorMessage(err))
    });

    async function share() {
        if (!link) return;
        const text = `Join "${group.name}" on FairShare to split expenses: ${link}`;
        if (canShare) {
            await navigator.share({ title: 'FairShare', text, url: link }).catch(() => undefined);
        } else {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }
    }

    function submit(e: FormEvent) {
        e.preventDefault();
        if (value.trim()) invite.mutate();
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title={`Invite to ${group.name}`}>
            <div className="space-y-6 pt-1">
                {link ? (
                    <div className="rounded-2xl bg-brand-soft p-4">
                        <p className="flex items-center gap-2 text-sm font-medium text-brand-ink">
                            <Link2 className="h-4 w-4" /> Invite link
                        </p>
                        <p className="mt-1 truncate text-sm text-muted">{link}</p>
                        <div className="mt-3 flex gap-2">
                            <Button size="sm" onClick={share}>
                                {canShare ? <Share2 className="h-4 w-4" /> : copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                {canShare ? 'Share link' : copied ? 'Copied' : 'Copy link'}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => reset.mutate()} loading={reset.isPending} title="Turn off the old link">
                                <RefreshCw className="h-4 w-4" /> New link
                            </Button>
                        </div>
                    </div>
                ) : (
                    <p className="text-sm text-muted">Ask an admin for the invite link, or invite someone directly below.</p>
                )}

                <form onSubmit={submit} className="space-y-3">
                    <Segmented
                        label="Invite by"
                        value={via}
                        onChange={(v) => {
                            setVia(v);
                            setValue('');
                            invite.reset();
                        }}
                        options={[
                            { value: 'email', label: 'Email' },
                            { value: 'phone', label: 'Phone' }
                        ]}
                    />
                    <Field label={via === 'email' ? 'Their email' : 'Their mobile number'}>
                        {(p) => (
                            <Input
                                {...p}
                                type={via === 'email' ? 'email' : 'tel'}
                                inputMode={via === 'email' ? 'email' : 'tel'}
                                placeholder={via === 'email' ? 'friend@example.com' : '98765 43210'}
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                            />
                        )}
                    </Field>
                    <FormError message={invite.error ? errorMessage(invite.error) : null} />
                    <Button type="submit" block loading={invite.isPending} disabled={!value.trim()}>
                        Send invite
                    </Button>
                </form>
            </div>
        </Dialog>
    );
}
