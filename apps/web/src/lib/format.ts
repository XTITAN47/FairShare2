import { formatMoney } from '@fairshare/shared/money';

export const money = (minor: number, currency = 'INR') => formatMoney(Math.abs(minor), currency);

/** "you owe ₹120" / "owes you ₹120" style wording from one signed balance. */
export function balanceText(amount: number, currency = 'INR') {
    if (amount === 0) return 'settled up';
    return amount > 0 ? `gets back ${money(amount, currency)}` : `owes ${money(amount, currency)}`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function timeAgo(iso: string) {
    const diff = (new Date(iso).getTime() - Date.now()) / 1000;
    const abs = Math.abs(diff);
    if (abs < 45) return 'just now';
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86_400) return rtf.format(Math.round(diff / 3600), 'hour');
    if (abs < 7 * 86_400) return rtf.format(Math.round(diff / 86_400), 'day');
    return shortDate(iso);
}

export function shortDate(iso: string) {
    const d = new Date(iso);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function monthLabel(iso: string) {
    return new Date(iso).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function initials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toUpperCase())
        .join('');
}

/** "2025-03-04" for <input type="date"> in local time. */
export function toDateInput(d: Date | string) {
    const date = new Date(d);
    const off = date.getTimezoneOffset();
    return new Date(date.getTime() - off * 60_000).toISOString().slice(0, 10);
}

/** Parses "1,234.50" or "1234.5" into paise; null when not a valid positive amount. */
export function parseAmount(input: string): number | null {
    const clean = input.replace(/[,\s₹]/g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
    const minor = Math.round(Number(clean) * 100);
    return minor > 0 ? minor : null;
}

export function amountInput(minor: number) {
    return (minor / 100).toFixed(2).replace(/\.00$/, '');
}
