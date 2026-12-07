import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { acceptSession, api, clearSession, getAccessToken, onSessionChange, refreshSession, type AuthResponse, type Profile } from './api';
import { cachedProfile } from './offline';
import { beforeSignOut, isNative, refreshStore } from './platform';

interface AuthState {
    user: Profile | null;
    /** True until the first silent refresh has finished. */
    loading: boolean;
    signIn: (res: AuthResponse) => Promise<void>;
    signOut: () => Promise<void>;
    setUser: (user: Profile) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<Profile | null>(null);
    const [loading, setLoading] = useState(true);
    const queryClient = useQueryClient();

    useEffect(() => onSessionChange(setUser), []);

    useEffect(() => {
        // Restore the session from the refresh cookie / stored token. If the server can't be
        // reached, open with the cached data of whoever was signed in (a 401 would have wiped it).
        refreshSession()
            .then((res) => {
                if (!res) {
                    const cached = cachedProfile();
                    if (cached) setUser(cached);
                }
            })
            .finally(() => setLoading(false));
        const reconnect = () => {
            if (!getAccessToken()) void refreshSession();
        };
        window.addEventListener('online', reconnect);
        return () => window.removeEventListener('online', reconnect);
    }, []);

    const signIn = useCallback(async (res: AuthResponse) => {
        await acceptSession(res);
    }, []);

    const signOut = useCallback(async () => {
        await Promise.all([...beforeSignOut].map((fn) => fn()));
        const token = isNative() ? await refreshStore.get() : undefined;
        await api('/auth/logout', { method: 'POST', body: token ? { refreshToken: token } : {}, auth: false }).catch(() => undefined);
        await clearSession();
        queryClient.clear();
    }, [queryClient]);

    const value = useMemo(() => ({ user, loading, signIn, signOut, setUser }), [user, loading, signIn, signOut]);
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth outside AuthProvider');
    return ctx;
}

/** The signed-in user; only for screens behind the auth gate. */
export function useMe() {
    const { user } = useAuth();
    if (!user) throw new Error('useMe without a user');
    return user;
}
