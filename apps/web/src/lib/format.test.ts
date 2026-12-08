import { describe, expect, it } from 'vitest';
import { amountInput, initials, parseAmount } from './format';

describe('parseAmount', () => {
    it.each([
        ['100', 10000],
        ['1,234.5', 123450],
        ['₹ 99.99', 9999],
        ['0.01', 1]
    ])('%s → %d paise', (input, expected) => expect(parseAmount(input)).toBe(expected));

    it.each(['', '0', '-5', '1.234', 'abc', '1e3'])('rejects %j', (input) => expect(parseAmount(input)).toBeNull());
});

describe('helpers', () => {
    it('formats input amounts without trailing zeros', () => {
        expect(amountInput(10000)).toBe('100');
        expect(amountInput(10050)).toBe('100.50');
    });
    it('makes initials', () => {
        expect(initials('asha  rao kumar')).toBe('AR');
        expect(initials('')).toBe('');
    });
});

describe('apiBase', () => {
    it('adds /api/v1 when the deploy setting leaves it out', async () => {
        const { apiBase } = await import('./api');
        expect(apiBase('https://fairshare2-2.onrender.com')).toBe('https://fairshare2-2.onrender.com/api/v1');
        expect(apiBase('https://fairshare2-2.onrender.com/')).toBe('https://fairshare2-2.onrender.com/api/v1');
        expect(apiBase('https://fairshare2-2.onrender.com/api/v1/')).toBe('https://fairshare2-2.onrender.com/api/v1');
        expect(apiBase('http://localhost:4000/api/v1')).toBe('http://localhost:4000/api/v1');
    });
});
