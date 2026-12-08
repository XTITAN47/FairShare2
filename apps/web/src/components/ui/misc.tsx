import { clsx } from 'clsx';
import type { HTMLAttributes, ReactNode } from 'react';
import { initials, money } from '../../lib/format';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
    return <div className={clsx('rounded-(--radius-card) border border-border bg-surface shadow-card', className)} {...rest} />;
}

const avatarHues = ['bg-teal-600', 'bg-sky-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600', 'bg-emerald-600', 'bg-indigo-600', 'bg-fuchsia-600'];

export function Avatar({ name, src, size = 'md', muted }: { name: string; src?: string | null; size?: 'sm' | 'md' | 'lg'; muted?: boolean }) {
    const hue = avatarHues[[...name].reduce((h, c) => h + c.charCodeAt(0), 0) % avatarHues.length];
    const dims = size === 'sm' ? 'h-7 w-7 text-[11px]' : size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-xs';
    if (src) return <img src={src} alt="" className={clsx('shrink-0 rounded-full object-cover', dims)} />;
    return (
        <span
            aria-hidden
            className={clsx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', dims, muted ? 'bg-subtle' : hue)}
        >
            {initials(name) || '?'}
        </span>
    );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'owe' | 'owed' | 'warn' }) {
    const tones = {
        neutral: 'bg-surface-2 text-muted',
        brand: 'bg-brand-soft text-brand-ink',
        owe: 'bg-owe-soft text-owe',
        owed: 'bg-owed-soft text-owed',
        warn: 'bg-warn-soft text-warn'
    };
    return <span className={clsx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', tones[tone])}>{children}</span>;
}

/** Signed amount from the viewer's point of view: green when they get money back. */
export function Amount({ value, currency, className, plain }: { value: number; currency?: string; className?: string; plain?: boolean }) {
    return (
        <span className={clsx('tabular font-semibold', !plain && (value > 0 ? 'text-owed' : value < 0 ? 'text-owe' : 'text-muted'), className)}>
            {money(value, currency)}
        </span>
    );
}

export function Skeleton({ className }: { className?: string }) {
    return <div className={clsx('animate-pulse rounded-lg bg-surface-2', className)} />;
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
    return (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-1/2" />
                        <Skeleton className="h-3 w-1/3" />
                    </div>
                    <Skeleton className="h-4 w-16" />
                </div>
            ))}
        </div>
    );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
    return (
        <div className="flex flex-col items-center px-6 py-12 text-center">
            {icon && <div className="mb-3 rounded-2xl bg-brand-soft p-3 text-brand-ink">{icon}</div>}
            <p className="font-semibold">{title}</p>
            {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
            {action && <div className="mt-5">{action}</div>}
        </div>
    );
}

export function Segmented<T extends string>({
    value,
    onChange,
    options,
    label
}: {
    value: T;
    onChange: (v: T) => void;
    options: { value: T; label: ReactNode }[];
    label: string;
}) {
    return (
        <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-surface-2 p-1">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={clsx(
                        'flex-1 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition',
                        value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'
                    )}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
    return (
        <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{children}</h2>
            {action}
        </div>
    );
}
