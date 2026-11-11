import { afterEach, describe, expect, it } from 'vitest';
import TikTokLiveApiSdk from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';
import {
    createEulerClients,
    resolveEulerClients,
    SignConfig
} from '@/lib/web/routes/euler/config';
import type { TikTokApiClients } from '@/index';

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
