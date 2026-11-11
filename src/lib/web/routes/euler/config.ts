import TikTokLiveApiSdk, { ClientConfiguration } from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';
import type { TikTokApiClients, TikTokApiKey } from '@/types/route';
import { VERSION } from '@/version';

/**
 * Should never be changed, used to identify the library in requests to TikTok's APIs
 */
export const LIBRARY_IDENTITY = 'ttlive-node';

/**
 * Gets the Electron version, if available.
 */
const ELECTRON_VERSION = process.versions?.electron;
const ELECTRON_TOKEN = ELECTRON_VERSION ? ` electron/${ELECTRON_VERSION}` : '';

/**
 * Allow caching of the API clients.
 *
 * Two SDKs share this configuration: `tiktok-live-api-sdk` serves the TikTok LIVE routes, and
 * `tiktok-api-sdk` serves request signing, which is not part of the LIVE package. They are created,
 * cached and passed around together as an `TikTokApiClients` bundle.
 *
 * `apiKey` is one key for both clients, or `{ tiktok, tiktokLive }` when each client has its own.
 */
export type SignConfig = Omit<Partial<ClientConfiguration>, 'apiKey'> & {
    apiKey?: TikTokApiKey,
    cachedInstances?: TikTokApiClients
};

export const SignConfig: SignConfig = {
    basePath: process.env.SIGN_API_URL || 'https://api.eulerstream.com',
    apiKey: process.env.SIGN_API_KEY,
    baseOptions: {
        headers: { 'User-Agent': `tiktok-live-connector/${VERSION} ${process.platform}${ELECTRON_TOKEN}` },
        validateStatus: () => true
    },
    cachedInstances: undefined
};

/**
 * Creates (or retrieves from cache) the Euler Stream API clients configured with SignConfig.
 *
 * Should be a global singleton to avoid unnecessary re-instantiations and to allow for dynamic config changes (e.g. API key rotation).
 *
 */
export function createEulerClients(): TikTokApiClients {
    if (SignConfig.cachedInstances) {
        return SignConfig.cachedInstances;
    }

    SignConfig.cachedInstances = {
        tiktok: new TikTokApiSdk(clientConfigFor('tiktok')),
        tiktokLive: new TikTokLiveApiSdk(clientConfigFor('tiktokLive'))
    };

    return SignConfig.cachedInstances;

}

/**
 * The SignConfig settings for one of the two clients, with that client's API key.
 *
 * Each client gets its own copy of the request options and headers. The SDK stores the key in the
 * headers it is given, so clients sharing one headers object would all send the key written last.
 */
function clientConfigFor(client: keyof TikTokApiClients): Partial<ClientConfiguration> {
    const { cachedInstances, apiKey, ...sharedConfig } = SignConfig;

    return {
        ...sharedConfig,
        apiKey: typeof apiKey === 'string' ? apiKey : apiKey?.[client],
        baseOptions: { ...sharedConfig.baseOptions, headers: { ...sharedConfig.baseOptions?.headers } }
    };
}

/**
 * Completes a bundle of Euler Stream API clients.
 *
 * - Nothing provided: the cached pair built from SignConfig.
 * - One client provided: the other is built from that client's configuration, so both use the
 *   same API key and base path.
 * - Both provided: used as they are.
 */
export function resolveEulerClients(provided: Partial<TikTokApiClients> = {}): TikTokApiClients {
    const { tiktok, tiktokLive } = provided;

    if (tiktok && tiktokLive) {
        return { tiktok, tiktokLive };
    }

    if (tiktokLive) {
        return { tiktok: new TikTokApiSdk(tiktokLive.configuration), tiktokLive };
    }

    if (tiktok) {
        return { tiktok, tiktokLive: new TikTokLiveApiSdk(tiktok.configuration) };
    }

    return createEulerClients();
}
