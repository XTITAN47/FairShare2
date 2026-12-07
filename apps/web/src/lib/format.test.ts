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
