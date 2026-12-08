import { useCallback, useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';

const EVENT = 'fs-theme-change';

function systemDark() {
    return matchMedia('(prefers-color-scheme: dark)').matches;
}

function apply(pref: ThemePref) {
    const dark = pref === 'dark' || (pref === 'system' && systemDark());
    document.documentElement.classList.toggle('dark', dark);
}

function saved(): ThemePref {
    return (localStorage.getItem('fs-theme') as ThemePref | null) ?? 'system';
}

/** Theme preference shared by every component that uses it (toggle in the header, picker on the profile page). */
export function useTheme() {
    const [pref, setPrefState] = useState<ThemePref>(saved);

    useEffect(() => {
        const sync = () => setPrefState(saved());
        window.addEventListener(EVENT, sync);
        return () => window.removeEventListener(EVENT, sync);
    }, []);

    useEffect(() => {
        apply(pref);
        if (pref !== 'system') return;
        const mq = matchMedia('(prefers-color-scheme: dark)');
        const onChange = () => apply('system');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [pref]);

    const setPref = useCallback((next: ThemePref) => {
        if (next === 'system') localStorage.removeItem('fs-theme');
        else localStorage.setItem('fs-theme', next);
        setPrefState(next);
        window.dispatchEvent(new Event(EVENT));
    }, []);

    return [pref, setPref] as const;
}

/** One-tap light/dark switch for headers; resolves "system" to what is showing now. */
export function useThemeToggle() {
    const [pref, setPref] = useTheme();
    const dark = pref === 'dark' || (pref === 'system' && systemDark());
    return { dark, toggle: () => setPref(dark ? 'light' : 'dark') };
}
