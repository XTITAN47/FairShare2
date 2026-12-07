import { describe, expect, it } from 'vitest';
import { buildUpiLink, formatMoney, splitByWeights, splitEqually, toMinor } from '../src';

describe('money', () => {
    it('converts without float drift', () => {
        expect(toMinor(0.1 + 0.2)).toBe(30);
        expect(toMinor(19.99)).toBe(1999);
    });

    it('splits equally with the remainder going to the first people', () => {
        expect(splitEqually(10000, 3)).toEqual([3334, 3333, 3333]);
        expect(splitEqually(2, 3)).toEqual([1, 1, 0]);
    });

    it('splits by weights and always sums exactly', () => {
        for (let run = 0; run < 1000; run++) {
            const total = Math.floor(Math.random() * 1_000_000);
            const weights = Array.from({ length: 1 + Math.floor(Math.random() * 8) }, () => Math.random() * 10);
            if (weights.every((w) => w === 0)) continue;
            const parts = splitByWeights(total, weights);
            expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
            parts.forEach((p) => expect(Number.isInteger(p) && p >= 0).toBe(true));
        }
    });

    it('rejects bad input', () => {
        expect(() => splitByWeights(10.5, [1])).toThrow();
        expect(() => splitByWeights(10, [0, 0])).toThrow();
    });

    it('formats rupees', () => {
        expect(formatMoney(150000)).toBe('₹1,500');
        expect(formatMoney(3333)).toBe('₹33.33');
    });

    it('builds a UPI link', () => {
        expect(buildUpiLink({ upiId: 'alice@okaxis', name: 'Alice', amount: 3333, note: 'Goa' }))
            .toBe('upi://pay?pa=alice%40okaxis&pn=Alice&cu=INR&am=33.33&tn=Goa');
    });
});
