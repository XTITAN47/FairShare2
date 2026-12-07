import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';

function apply(pref: ThemePref) {
    const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
}

export function useTheme() {
    const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem('fs-theme') as ThemePref | null) ?? 'system');

    useEffect(() => {
        apply(pref);
        if (pref === 'system') localStorage.removeItem('fs-theme');
        else localStorage.setItem('fs-theme', pref);
        if (pref !== 'system') return;
        const mq = matchMedia('(prefers-color-scheme: dark)');
        const onChange = () => apply('system');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [pref]);

    return [pref, setPref] as const;
}
