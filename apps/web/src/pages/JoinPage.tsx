import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { Button } from '../components/ui/button';
import { FormError } from '../components/ui/field';
import { Card, Empty, Skeleton } from '../components/ui/misc';
import { ApiError, errorMessage, get, post } from '../lib/api';
import type { JoinPreview } from '../lib/types';

export default function JoinPage() {
    const { token = '' } = useParams();
    const navigate = useNavigate();
    const qc = useQueryClient();
    const [claim, setClaim] = useState('');
    const preview = useQuery({
        queryKey: ['join', token],
        queryFn: () => get<JoinPreview>(`/groups/join/${token}`),
        // A link that doesn't exist won't start working, but a server that is waking up (the free
        // plan sleeps after a quiet spell) or a dropped connection will: keep trying for about a minute.
        retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 4,
        retryDelay: 15_000
    });
    const join = useMutation({
        mutationFn: () => post<{ groupId: string }>(`/groups/join/${token}`, claim ? { claimMemberId: claim } : {}),
        onSuccess: () => {
            void qc.invalidateQueries();
            navigate(`/groups/${preview.data!.groupId}`, { replace: true });
        }
    });

    if (preview.isLoading) return <Skeleton className="h-48 w-full rounded-2xl" />;
    // Only a "not found" means the link itself is bad (reset by an admin, or the group archived).
    const deadLink = preview.error instanceof ApiError && preview.error.status === 404;
    if (preview.error && !deadLink) {
        return (
            <Empty
                title="Couldn't open this invite right now"
                action={
                    <Button onClick={() => void preview.refetch()} loading={preview.isFetching}>
                        Try again
                    </Button>
                }
            >
                {preview.error instanceof ApiError ? errorMessage(preview.error) : 'The server did not answer. Check your connection and try again in a moment.'} The link itself is fine.
            </Empty>
        );
    }
    if (preview.error || !preview.data) {
        return (
            <Empty title="This invite link doesn't work" action={<Button onClick={() => navigate('/')}>Go home</Button>}>
                It may have been reset by the group admin. Ask them for a new one.
            </Empty>
        );
    }
    const p = preview.data;
    if (p.alreadyMember) return <Navigate to={`/groups/${p.groupId}`} replace />;

    return (
        <Card className="mx-auto max-w-md p-6 text-center animate-up">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
                <Users className="h-7 w-7" />
            </span>
            <h1 className="mt-4 text-xl font-semibold">Join {p.groupName}?</h1>
            <p className="mt-1 text-sm text-muted">{p.memberCount} people are splitting expenses here.</p>

            {p.placeholders.length > 0 && (
                <fieldset className="mt-6 text-left">
                    <legend className="mb-2 text-sm font-medium">Are you one of these people?</legend>
                    <p className="mb-3 text-xs text-muted">They were added before having an account. Pick yourself to keep your share of past expenses.</p>
                    <div className="space-y-2">
                        {[{ id: '', name: "No, I'm new here" }, ...p.placeholders].map((ph) => (
                            <label key={ph.id || 'new'} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2.5 has-checked:border-brand has-checked:bg-brand-soft">
                                <input type="radio" name="claim" className="accent-(--color-brand)" checked={claim === ph.id} onChange={() => setClaim(ph.id)} />
                                <span className="text-sm">{ph.id ? `I'm “${ph.name}”` : ph.name}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>
            )}

            <div className="mt-6 space-y-3">
                <FormError message={join.error ? errorMessage(join.error) : null} />
                <Button block size="lg" onClick={() => join.mutate()} loading={join.isPending}>
                    Join group
                </Button>
            </div>
        </Card>
    );
}
