import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, FormError, Input } from '../../components/ui/field';
import { errorMessage } from '../../lib/api';
import { groupApi, keys, useInvalidateGroup } from '../../lib/queries';
import type { GroupContext } from '../../pages/GroupPage';

export function GroupSettingsDialog({ open, onOpenChange, ctx }: { open: boolean; onOpenChange: (o: boolean) => void; ctx: GroupContext }) {
    const { group, me, canManage } = ctx;
    const [name, setName] = useState(group.name);
    const invalidate = useInvalidateGroup();
    const qc = useQueryClient();
    const navigate = useNavigate();
    const isOwner = group.me.role === 'OWNER';

    const update = useMutation({
        mutationFn: (body: Record<string, unknown>) => groupApi.update(group.id, body),
        onSuccess: () => void invalidate(group.id),
        onError: (err) => toast.error(errorMessage(err))
    });
    const leave = useMutation({
        mutationFn: () => groupApi.leave(group.id),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: keys.summary });
            navigate('/');
        }
    });
    const remove = useMutation({
        mutationFn: () => groupApi.remove(group.id),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: keys.summary });
            navigate('/');
            toast('Group deleted');
        }
    });

    function rename(e: FormEvent) {
        e.preventDefault();
        if (name.trim() && name.trim() !== group.name) update.mutate({ name: name.trim() });
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title="Group settings">
            <div className="space-y-6 pt-1">
                {canManage && (
                    <>
                        <form onSubmit={rename} className="flex items-end gap-2">
                            <Field label="Name" className="flex-1">
                                {(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
                            </Field>
                            <Button type="submit" variant="secondary" disabled={!name.trim() || name.trim() === group.name} loading={update.isPending}>
                                Save
                            </Button>
                        </form>

                        <label className="flex cursor-pointer items-start gap-3">
                            <input
                                type="checkbox"
                                className="mt-1 h-4 w-4 accent-(--color-brand)"
                                checked={group.simplifyDebts}
                                onChange={(e) => update.mutate({ simplifyDebts: e.target.checked })}
                            />
                            <span>
                                <span className="block text-sm font-medium">Simplify debts</span>
                                <span className="block text-sm text-muted">Fewest payments overall. Someone may end up paying a person they didn't share an expense with.</span>
                            </span>
                        </label>

                        <label className="flex cursor-pointer items-start gap-3">
                            <input type="checkbox" className="mt-1 h-4 w-4 accent-(--color-brand)" checked={group.archived} onChange={(e) => update.mutate({ archived: e.target.checked })} />
                            <span>
                                <span className="block text-sm font-medium">Archived</span>
                                <span className="block text-sm text-muted">Read-only. Good for finished trips.</span>
                            </span>
                        </label>
                    </>
                )}

                <div className="space-y-2 border-t border-border pt-5">
                    {!isOwner && (
                        <>
                            <Button variant="outline" block className="text-owe" loading={leave.isPending} onClick={() => leave.mutate()} disabled={me.balance !== 0}>
                                Leave group
                            </Button>
                            {me.balance !== 0 && <p className="text-center text-xs text-muted">Settle up first. Leaving is possible once your balance is zero.</p>}
                            <FormError message={leave.error ? errorMessage(leave.error) : null} />
                        </>
                    )}
                    {isOwner && (
                        <>
                            <Button
                                variant="danger"
                                block
                                loading={remove.isPending}
                                onClick={() => {
                                    if (confirm(`Delete "${group.name}" for everyone? This can't be undone.`)) remove.mutate();
                                }}
                            >
                                Delete group
                            </Button>
                            <p className="text-center text-xs text-muted">Only possible when everyone is settled up. To leave instead, make someone else the owner first.</p>
                            <FormError message={remove.error ? errorMessage(remove.error) : null} />
                        </>
                    )}
                </div>
            </div>
        </Dialog>
    );
}
