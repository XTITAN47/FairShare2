import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage, get, post, type Profile } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export default function VerifyEmailPage() {
    const [params] = useSearchParams();
    const { user, setUser } = useAuth();
    const qc = useQueryClient();
    const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
    const [message, setMessage] = useState('');
    const started = useRef(false);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        post('/auth/email/verify', { token: params.get('token') ?? '' })
            .then(async () => {
                setState('done');
                if (user) {
                    setUser(await get<Profile>('/me'));
                    // Invites sent to this address can now be seen.
                    void qc.invalidateQueries();
                }
            })
            .catch((err) => {
                setState('failed');
                setMessage(errorMessage(err));
            });
    }, [params, user, setUser, qc]);

    return (
        <div className="text-center">
            {state === 'working' && <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted" />}
            {state === 'done' && (
                <>
                    <CheckCircle2 className="mx-auto mb-4 h-10 w-10 text-owed" />
                    <h1 className="text-2xl font-semibold">Email confirmed</h1>
                    <p className="mt-2 text-sm text-muted">Friends can now invite you by email.</p>
                </>
            )}
            {state === 'failed' && (
                <>
                    <XCircle className="mx-auto mb-4 h-10 w-10 text-owe" />
                    <h1 className="text-2xl font-semibold">That didn't work</h1>
                    <p className="mt-2 text-sm text-muted">{message}</p>
                </>
            )}
            {state !== 'working' && (
                <Link to={user ? '/' : '/login'} className="mt-8 inline-block text-sm font-medium text-brand hover:underline">
                    {user ? 'Go to FairShare' : 'Sign in'}
                </Link>
            )}
        </div>
    );
}
