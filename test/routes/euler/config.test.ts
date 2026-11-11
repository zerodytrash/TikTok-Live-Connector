import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import TikTokLiveApiSdk from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';
import {
    createEulerClients,
    resolveEulerClients,
    SignConfig
} from '@/lib/web/routes/euler/config';
import type { TikTokApiClients } from '@/index';
import { sentApiKeys } from '../../lib';

describe('Euler API clients', () => {
    afterEach(() => {
        SignConfig.cachedInstances = undefined;
    });

    it('creates both clients from SignConfig and caches the pair', () => {
        // Annotated with the type from the package entry: `typecheck:test` fails if
        // TikTokApiClients stops being exported there.
        const clients: TikTokApiClients = createEulerClients();

        expect(clients.tiktok).toBeInstanceOf(TikTokApiSdk);
        expect(clients.tiktokLive).toBeInstanceOf(TikTokLiveApiSdk);
        expect(createEulerClients()).toBe(clients);
        expect(SignConfig.cachedInstances).toBe(clients);
    });

    it('resolves to the cached pair when no client is provided', () => {
        expect(resolveEulerClients()).toBe(createEulerClients());
        expect(resolveEulerClients({})).toBe(createEulerClients());
    });

    it('builds the TikTok API client from a provided LIVE client', () => {
        const tiktokLive = new TikTokLiveApiSdk({ apiKey: 'live-key', basePath: 'https://sign.example.test' });

        const clients = resolveEulerClients({ tiktokLive });

        expect(clients.tiktokLive).toBe(tiktokLive);
        expect(clients.tiktok).toBeInstanceOf(TikTokApiSdk);
        expect(clients.tiktok.configuration.basePath).toBe('https://sign.example.test');
        expect(clients.tiktok.configuration.baseOptions?.headers?.['X-Api-Key']).toBe('live-key');
        expect(SignConfig.cachedInstances).toBeUndefined();
    });

    it('builds the LIVE client from a provided TikTok API client', () => {
        const tiktok = new TikTokApiSdk({ apiKey: 'api-key', basePath: 'https://sign.example.test' });

        const clients = resolveEulerClients({ tiktok });

        expect(clients.tiktok).toBe(tiktok);
        expect(clients.tiktokLive).toBeInstanceOf(TikTokLiveApiSdk);
        expect(clients.tiktokLive.configuration.basePath).toBe('https://sign.example.test');
        expect(clients.tiktokLive.configuration.baseOptions?.headers?.['X-Api-Key']).toBe('api-key');
    });

    it('uses both clients as given', () => {
        const tiktok = new TikTokApiSdk({ apiKey: 'api-key' });
        const tiktokLive = new TikTokLiveApiSdk({ apiKey: 'live-key' });

        const clients = resolveEulerClients({ tiktok, tiktokLive });

        expect(clients.tiktok).toBe(tiktok);
        expect(clients.tiktokLive).toBe(tiktokLive);
    });
});

describe('Euler API keys', () => {
    const originalApiKey = SignConfig.apiKey;

    beforeEach(() => {
        SignConfig.cachedInstances = undefined;
    });

    afterEach(() => {
        SignConfig.apiKey = originalApiKey;
        SignConfig.cachedInstances = undefined;
    });

    it('sends one configured key from both clients', async () => {
        SignConfig.apiKey = 'shared-key';

        expect(await sentApiKeys(createEulerClients())).toEqual({ tiktok: 'shared-key', tiktokLive: 'shared-key' });
    });

    it('sends each client its own key when one key per client is configured', async () => {
        SignConfig.apiKey = { tiktok: 'api-key', tiktokLive: 'live-key' };

        expect(await sentApiKeys(createEulerClients())).toEqual({ tiktok: 'api-key', tiktokLive: 'live-key' });
    });

    it('does not write the key into the request options that SignConfig shares between clients', () => {
        SignConfig.apiKey = 'shared-key';

        createEulerClients();

        expect(Object.keys(SignConfig.baseOptions?.headers ?? {})).not.toContain('X-Api-Key');
    });

    it('leaves clients that were already handed out on their own key when the configured key changes', async () => {
        SignConfig.apiKey = 'first-key';
        const first = createEulerClients();

        SignConfig.apiKey = 'second-key';
        SignConfig.cachedInstances = undefined;
        const second = createEulerClients();

        expect(await sentApiKeys(first)).toEqual({ tiktok: 'first-key', tiktokLive: 'first-key' });
        expect(await sentApiKeys(second)).toEqual({ tiktok: 'second-key', tiktokLive: 'second-key' });
    });
});
