import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/field';
import { Card } from '../components/ui/misc';
import { errorMessage } from '../lib/api';
import { groupApi } from '../lib/queries';
import type { Invite } from '../lib/types';

/** A pending invite. If the group has members without an account, the invitee can say "that's me". */
export function InviteCard({ invite }: { invite: Invite }) {
    const [claim, setClaim] = useState('');
    const qc = useQueryClient();
    const navigate = useNavigate();
    const respond = useMutation({
        mutationFn: (accept: boolean) => groupApi.respondInvite(invite.id, accept, accept && claim ? claim : undefined),
        onSuccess: (_r, accept) => {
            void qc.invalidateQueries();
            if (accept) navigate(`/groups/${invite.groupId}`);
        },
        onError: (err) => toast.error(errorMessage(err))
    });

    return (
        <Card className="p-4">
            <div className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                    <Mail className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm">
                        <span className="font-semibold">{invite.invitedBy}</span> invited you to <span className="font-semibold">{invite.groupName}</span>
                    </p>
                    {invite.placeholders.length > 0 && (
                        <label className="mt-3 block text-xs text-muted">
                            Already in the group under another name?
                            <Select className="mt-1 h-9 text-sm" value={claim} onChange={(e) => setClaim(e.target.value)}>
                                <option value="">No, join as myself</option>
                                {invite.placeholders.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        I'm “{p.name}”
                                    </option>
                                ))}
                            </Select>
                        </label>
                    )}
                    <div className="mt-3 flex gap-2">
                        <Button size="sm" onClick={() => respond.mutate(true)} loading={respond.isPending && respond.variables}>
                            Join
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => respond.mutate(false)} loading={respond.isPending && !respond.variables}>
                            Decline
                        </Button>
                    </div>
                </div>
            </div>
        </Card>
    );
}
