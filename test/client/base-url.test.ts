import { describe, expect, it } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';

const baseUrlOf = (host: string): string => (new TikTokLiveConnection('creator').webClient as any).getBaseUrl(host);

describe('WebcastHttpClient.getBaseUrl', () => {
    it('uses https for TikTok hosts', () => {
        expect(baseUrlOf('webcast.tiktok.com')).toBe('https://webcast.tiktok.com');
        expect(baseUrlOf('www.tiktok.com')).toBe('https://www.tiktok.com');
    });

    it('uses http for loopback hosts', () => {
        expect(baseUrlOf('localhost:8080')).toBe('http://localhost:8080');
        expect(baseUrlOf('127.0.0.1')).toBe('http://127.0.0.1');
        expect(baseUrlOf('[::1]:3000')).toBe('http://[::1]:3000');
    });
});
