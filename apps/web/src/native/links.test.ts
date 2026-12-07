import { describe, expect, it } from 'vitest';
import { isOlder, pathFromLink } from './index';

describe('pathFromLink', () => {
    it('maps invite and account links into the app', () => {
        expect(pathFromLink('https://fairshare.app/join/abc123')).toBe('/join/abc123');
        expect(pathFromLink('fairshare://join/abc123')).toBe('/join/abc123');
        expect(pathFromLink('https://fairshare.app/reset-password?token=t1')).toBe('/reset-password?token=t1');
    });

    it('ignores anything else', () => {
        expect(pathFromLink('https://fairshare.app/admin')).toBeNull();
        expect(pathFromLink('not a url')).toBeNull();
        expect(pathFromLink('fairshare://joined')).toBeNull();
    });
});

describe('isOlder', () => {
    it('compares x.y.z versions numerically', () => {
        expect(isOlder('2.0.0', '2.0.1')).toBe(true);
        expect(isOlder('2.10.0', '2.9.0')).toBe(false);
        expect(isOlder('2.1.0', '2.1.0')).toBe(false);
        expect(isOlder('v2.0.0', '2.1.0')).toBe(true);
    });
});
