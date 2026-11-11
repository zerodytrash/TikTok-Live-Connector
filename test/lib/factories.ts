import type { WebcastHttpClient } from '@/lib/web/lib/http-client';
import type { CookieSessionBundle, OAuthTokenSessionBundle } from '@/types/client';
import type TikTokLiveApiSdk from 'tiktok-live-api-sdk';
import type TikTokApiSdk from 'tiktok-api-sdk';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { vi } from 'vitest';

/**
 * The API key each SDK client sends, read from one request per client made through a stub
 * transport. Nothing reaches the network.
 */
export async function sentApiKeys(
    clients: { tiktok: TikTokApiSdk, tiktokLive: TikTokLiveApiSdk }
): Promise<{ tiktok: unknown, tiktokLive: unknown }> {
    const stubTransport = {
        adapter: async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => (
            { data: {}, status: 200, statusText: 'OK', headers: {}, config }
        )
    };

    const [tiktok, tiktokLive] = await Promise.all([
        clients.tiktok.accounts.getRateLimits(undefined, stubTransport),
        clients.tiktokLive.accounts.getRateLimits(undefined, stubTransport)
    ]);

    return {
        tiktok: tiktok.config.headers.get('X-Api-Key'),
        tiktokLive: tiktokLive.config.headers.get('X-Api-Key')
    };
}

export function createCookieSessionBundle(
    overrides: Partial<CookieSessionBundle['value']> = {}
): CookieSessionBundle {
    return {
        type: 'cookie',
        value: {
            sessionId: 'session-id',
            ttTargetIdc: 'useast1a',
            ...overrides
        }
    };
}

export function createOAuthTokenSessionBundle(value: string = 'oauth-token'): OAuthTokenSessionBundle {
    return {
        type: 'oAuthToken',
        value
    };
}

export function createMockWebClient(overrides: Record<string, any> = {}) {
    const cookieJar = {
        getCookieString: vi.fn<() => Promise<string>>(async () => ''),
        getSessionBundle: vi.fn<() => Promise<CookieSessionBundle | null>>(async () => null),
        processSetCookieHeader: vi.fn(async () => undefined),
        setCookie: vi.fn(async () => undefined),
        setSessionBundle: vi.fn(async () => undefined)
    };

    const webClient = {
        roomId: '',
        clientParams: {
            aid: '1988'
        },
        clientHeaders: {
            'User-Agent': 'vitest-agent'
        },
        oAuthSessionBundle: null,
        cookieJar,
        getHtmlFromTikTokWebsite: vi.fn(),
        getJsonObjectFromTikTokApi: vi.fn(),
        getJsonObjectFromWebcastApi: vi.fn()
    };

    return {
        ...webClient,
        ...overrides,
        cookieJar: {
            ...cookieJar,
            ...(overrides.cookieJar || {})
        }
    } as WebcastHttpClient & typeof webClient;
}

export function createMockEulerClient(
    overrides: {
        configuration?: Record<string, any>,
        anchors?: Record<string, any>,
        rooms?: Record<string, any>
    } = {}
) {
    const client = {
        configuration: {
            basePath: 'https://api.eulerstream.com',
            ...(overrides.configuration || {})
        },
        anchors: {
            retrieveRoomId: vi.fn(),
            retrieveRoomInfo: vi.fn(),
            ...(overrides.anchors || {})
        },
        rooms: {
            fetchWebcastURL: vi.fn(),
            sendRoomChat: vi.fn(),
            ...(overrides.rooms || {})
        }
    };

    return client as TikTokLiveApiSdk & typeof client;
}

/**
 * Mock of the TikTok API client (`tiktok-api-sdk`). Request signing lives there,
 * not in the TikTok LIVE SDK that `createMockEulerClient` stands in for.
 */
export function createMockTikTokApiClient(
    overrides: {
        configuration?: Record<string, any>,
        signing?: Record<string, any>
    } = {}
) {
    const client = {
        configuration: {
            basePath: 'https://api.eulerstream.com',
            ...(overrides.configuration || {})
        },
        signing: {
            signTikTokUrl: vi.fn(),
            ...(overrides.signing || {})
        }
    };

    return client as unknown as TikTokApiSdk & typeof client;
}

/**
 * The `apiClients` bundle that routes take, with both SDK clients mocked. Pass the mock a test
 * asserts on; the other one is filled in.
 */
export function createMockApiClients(
    overrides: {
        tiktok?: ReturnType<typeof createMockTikTokApiClient>,
        tiktokLive?: ReturnType<typeof createMockEulerClient>
    } = {}
) {
    return {
        tiktok: overrides.tiktok ?? createMockTikTokApiClient(),
        tiktokLive: overrides.tiktokLive ?? createMockEulerClient()
    };
}

export function createAxiosResponse<T>(
    data: T,
    overrides: Partial<AxiosResponse<T>> = {}
): AxiosResponse<T> {
    return {
        data,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: { headers: {} } as InternalAxiosRequestConfig,
        ...overrides
    };
}

export type MockWebClient = ReturnType<typeof createMockWebClient>;
export type MockEulerClient = ReturnType<typeof createMockEulerClient>;
