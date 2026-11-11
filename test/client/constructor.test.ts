import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { SignConfig } from '@/lib/web/routes/euler/config';
import type { TikTokApiKey } from '@/index';
import { sentApiKeys } from '../lib';

describe('TikTokLiveConnection constructor', () => {
    it('can be constructed with only a uniqueId, as documented in the README', () => {
        const connection = new TikTokLiveConnection('tv_asahi_news');

        expect(connection.uniqueId).toBe('tv_asahi_news');
        expect(connection.options).toEqual({
            processInitialData: true,
            fetchRoomInfoOnConnect: true,
            enableExtendedGiftInfo: false,
            authenticateWs: undefined,
            useMobile: undefined
        });
    });
});

describe('TikTokLiveConnection apiKey option', () => {
    const originalApiKey = SignConfig.apiKey;

    beforeEach(() => {
        SignConfig.cachedInstances = undefined;
    });

    afterEach(() => {
        SignConfig.apiKey = originalApiKey;
        SignConfig.cachedInstances = undefined;
    });

    it('uses one apiKey for both SDK clients', async () => {
        const connection = new TikTokLiveConnection('tv_asahi_news', { apiKey: 'shared-key' });

        expect(await sentApiKeys(connection.apiClients)).toEqual({ tiktok: 'shared-key', tiktokLive: 'shared-key' });
    });

    it('uses a separate apiKey for each SDK client', async () => {
        // Annotated with the type from the package entry: `typecheck:test` fails if
        // TikTokApiKey stops being exported there.
        const apiKey: TikTokApiKey = { tiktok: 'api-key', tiktokLive: 'live-key' };

        const connection = new TikTokLiveConnection('tv_asahi_news', { apiKey });

        expect(await sentApiKeys(connection.apiClients)).toEqual({ tiktok: 'api-key', tiktokLive: 'live-key' });
    });

    it('still accepts the deprecated signApiKey as one key for both SDK clients', async () => {
        const connection = new TikTokLiveConnection('tv_asahi_news', { signApiKey: 'legacy-key' });

        expect(await sentApiKeys(connection.apiClients)).toEqual({ tiktok: 'legacy-key', tiktokLive: 'legacy-key' });
    });

    it('prefers apiKey when the deprecated signApiKey is passed as well', async () => {
        const connection = new TikTokLiveConnection('tv_asahi_news', { apiKey: 'new-key', signApiKey: 'legacy-key' });

        expect(await sentApiKeys(connection.apiClients)).toEqual({ tiktok: 'new-key', tiktokLive: 'new-key' });
    });
});
