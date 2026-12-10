import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';

const requestTimeoutOf = (connection: TikTokLiveConnection): number | undefined =>
    (connection.webClient as any)._gotInstance.defaults.options.timeout.request;

describe('webClientOptions.timeout', () => {
    let server: Server | undefined;

    afterEach(async () => {
        await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
        server = undefined;
    });

    it('defaults to TIKTOK_CLIENT_TIMEOUT', () => {
        vi.stubEnv('TIKTOK_CLIENT_TIMEOUT', '4321');
        expect(requestTimeoutOf(new TikTokLiveConnection('creator'))).toBe(4321);
    });

    it('uses the timeout passed in webClientOptions', () => {
        const connection = new TikTokLiveConnection('creator', { webClientOptions: { timeout: { request: 1234 } } });
        expect(requestTimeoutOf(connection)).toBe(1234);
    });

    it('falls back to 10000 ms when TIKTOK_CLIENT_TIMEOUT is unset', () => {
        vi.stubEnv('TIKTOK_CLIENT_TIMEOUT', '');
        expect(requestTimeoutOf(new TikTokLiveConnection('creator'))).toBe(10000);
    });

    it('prefers webClientOptions.timeout over TIKTOK_CLIENT_TIMEOUT', () => {
        vi.stubEnv('TIKTOK_CLIENT_TIMEOUT', '4321');
        const connection = new TikTokLiveConnection('creator', { webClientOptions: { timeout: { request: 1234 } } });
        expect(requestTimeoutOf(connection)).toBe(1234);
    });

    it('keeps the default request timeout when only other timeout fields are passed', () => {
        vi.stubEnv('TIKTOK_CLIENT_TIMEOUT', '4321');
        const connection = new TikTokLiveConnection('creator', { webClientOptions: { timeout: { connect: 500 } } });
        const timeout = (connection.webClient as any)._gotInstance.defaults.options.timeout;
        expect(timeout.request).toBe(4321);
        expect(timeout.connect).toBe(500);
    });

    it('does not accept a cookie jar and keeps using its own', () => {
        const foreignJar = { setCookie: async () => {}, getCookieString: async () => '' };
        const connection = new TikTokLiveConnection('creator', {
            // @ts-expect-error cookieJar is managed by the client and is not part of WebcastGotHttpConfig
            webClientOptions: { cookieJar: foreignJar, timeout: { request: 1234 } }
        });
        const options = (connection.webClient as any)._gotInstance.defaults.options;
        expect(options.cookieJar).toBe(connection.webClient.cookieJar);
        expect(options.timeout.request).toBe(1234);
    });

    it('aborts a slow request after the configured timeout', async () => {
        server = createServer((_req, res) => setTimeout(() => res.end('{}'), 2000));
        await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;

        const connection = new TikTokLiveConnection('creator', { webClientOptions: { timeout: { request: 100 }, retry: { limit: 0 } } });
        const started = Date.now();
        await expect((connection.webClient as any)._gotInstance(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(Date.now() - started).toBeLessThan(1500);
    });
});
