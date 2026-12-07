/**
 * All money is handled as integer minor units (paise for INR).
 * Never add or multiply rupee floats; convert at the edges.
 */

export const toMinor = (major: number): number => Math.round(major * 100);

export const toMajor = (minor: number): number => minor / 100;

/**
 * Split `total` into parts proportional to `weights` using the largest
 * remainder method, so the parts always add up to exactly `total`.
 * Ties go to the earlier entry, which keeps results stable.
 */
export function splitByWeights(total: number, weights: number[]): number[] {
    if (!Number.isInteger(total) || total < 0) {
        throw new RangeError('total must be a non-negative integer');
    }
    if (weights.length === 0) return [];
    if (weights.some((w) => !Number.isFinite(w) || w < 0)) {
        throw new RangeError('weights must be non-negative numbers');
    }

    const weightSum = weights.reduce((a, b) => a + b, 0);
    if (weightSum === 0) {
        throw new RangeError('at least one weight must be positive');
    }

    const exact = weights.map((w) => (total * w) / weightSum);
    const parts = exact.map((x) => Math.floor(x));
    let leftover = total - parts.reduce((a, b) => a + b, 0);

    const order = exact
        .map((x, i) => ({ i, frac: x - Math.floor(x) }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);

    for (let k = 0; leftover > 0; k = (k + 1) % order.length) {
        const entry = order[k]!;
        parts[entry.i] = parts[entry.i]! + 1;
        leftover--;
    }

    return parts;
}

export const splitEqually = (total: number, count: number): number[] =>
    splitByWeights(total, Array.from({ length: count }, () => 1));

export function formatMoney(minor: number, currency = 'INR', locale = 'en-IN'): string {
    return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
        maximumFractionDigits: 2
    }).format(minor / 100);
}
