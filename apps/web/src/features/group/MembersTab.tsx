import { useMutation } from '@tanstack/react-query';
import { MoreHorizontal, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, Input } from '../../components/ui/field';
import { Amount, Avatar, Badge, Card, SectionTitle } from '../../components/ui/misc';
import { errorMessage } from '../../lib/api';
import { groupApi, useInvalidateGroup } from '../../lib/queries';
import type { Member } from '../../lib/types';
import type { GroupContext } from '../../pages/GroupPage';

export function MembersTab({ ctx, onInvite }: { ctx: GroupContext; onInvite: () => void }) {
    const { group, me, canManage } = ctx;
    const [adding, setAdding] = useState(false);
    const [selected, setSelected] = useState<Member | null>(null);
    const active = group.members.filter((m) => !m.leftAt);
    const former = group.members.filter((m) => m.leftAt);

    return (
        <div className="space-y-6">
            <div className="flex gap-2">
                <Button onClick={onInvite} className="flex-1">
                    <UserPlus className="h-4 w-4" /> Invite people
                </Button>
                <Button variant="outline" onClick={() => setAdding(true)} className="flex-1">
                    Add without an account
                </Button>
            </div>

            <section>
                <SectionTitle>{active.length} members</SectionTitle>
                <Card className="divide-y divide-border">
                    {active.map((m) => (
                        <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                            <Avatar name={m.name} src={m.avatarUrl} />
                            <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">
                                    {m.name} {m.id === me.id && <span className="text-muted">(you)</span>}
                                </p>
                                <div className="mt-0.5 flex gap-1.5">
                                    {m.role === 'OWNER' && <Badge tone="brand">owner</Badge>}
                                    {m.role === 'ADMIN' && <Badge tone="brand">admin</Badge>}
                                    {m.isPlaceholder && <Badge>no account yet</Badge>}
                                    {m.upiId && <Badge>UPI</Badge>}
                                </div>
                            </div>
                            {m.balance !== 0 && <Amount value={m.balance} currency={group.currency} className="text-sm" />}
                            {canManage && m.id !== me.id && m.role !== 'OWNER' && (
                                <Button size="icon" variant="ghost" onClick={() => setSelected(m)} aria-label={`Manage ${m.name}`}>
                                    <MoreHorizontal className="h-5 w-5" />
                                </Button>
                            )}
                        </div>
                    ))}
                </Card>
                <p className="mt-2 px-1 text-xs text-muted">
                    People without an account can still be part of expenses. When they join with the invite link, they can claim their name and keep the history.
                </p>
            </section>

            {former.length > 0 && (
                <section>
                    <SectionTitle>Former members</SectionTitle>
                    <Card className="divide-y divide-border opacity-80">
                        {former.map((m) => (
                            <div key={m.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                                <Avatar name={m.name} muted size="sm" />
                                <span className="flex-1">{m.name}</span>
                                {m.balance !== 0 && <Amount value={m.balance} currency={group.currency} />}
                            </div>
                        ))}
                    </Card>
                </section>
            )}

            <AddPlaceholderDialog open={adding} onOpenChange={setAdding} groupId={group.id} />
            {selected && <ManageMemberDialog ctx={ctx} member={selected} onClose={() => setSelected(null)} />}
        </div>
    );
}

function AddPlaceholderDialog({ open, onOpenChange, groupId }: { open: boolean; onOpenChange: (o: boolean) => void; groupId: string }) {
    const [name, setName] = useState('');
    const invalidate = useInvalidateGroup();
    const add = useMutation({
        mutationFn: () => groupApi.addPlaceholder(groupId, name.trim()),
        onSuccess: () => {
            void invalidate(groupId);
            setName('');
            onOpenChange(false);
        },
        onError: (err) => toast.error(errorMessage(err))
    });
    function submit(e: FormEvent) {
        e.preventDefault();
        if (name.trim()) add.mutate();
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange} title="Add someone without an account" description="Track their share now. They can claim it later when they join.">
            <form onSubmit={submit} className="space-y-4 pt-2">
                <Field label="Name">{(p) => <Input {...p} autoFocus placeholder="e.g. Rahul" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
                <Button type="submit" block loading={add.isPending} disabled={!name.trim()}>
                    Add to group
                </Button>
            </form>
        </Dialog>
    );
}

function ManageMemberDialog({ ctx, member, onClose }: { ctx: GroupContext; member: Member; onClose: () => void }) {
    const { group } = ctx;
    const invalidate = useInvalidateGroup();
    const run = useMutation({
        mutationFn: (fn: () => Promise<unknown>) => fn(),
        onSuccess: () => {
            void invalidate(group.id);
            onClose();
        },
        onError: (err) => toast.error(errorMessage(err))
    });
    const isOwner = group.me.role === 'OWNER';

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()} title={member.name}>
            <div className="space-y-2 pt-1">
                {!member.isPlaceholder && member.role === 'MEMBER' && (
                    <Button variant="outline" block onClick={() => run.mutate(() => groupApi.setRole(group.id, member.id, 'ADMIN'))}>
                        Make admin
                    </Button>
                )}
                {member.role === 'ADMIN' && (
                    <Button variant="outline" block onClick={() => run.mutate(() => groupApi.setRole(group.id, member.id, 'MEMBER'))}>
                        Remove admin rights
                    </Button>
                )}
                {isOwner && !member.isPlaceholder && (
                    <Button variant="outline" block onClick={() => run.mutate(() => groupApi.transferOwnership(group.id, member.id))}>
                        Make owner (you become admin)
                    </Button>
                )}
                <Button variant="ghost" block className="text-owe" disabled={member.balance !== 0} onClick={() => run.mutate(() => groupApi.removeMember(group.id, member.id))}>
                    Remove from group
                </Button>
                {member.balance !== 0 && <p className="text-center text-xs text-muted">Settle {member.name}'s balance before removing them.</p>}
            </div>
        </Dialog>
    );
}
