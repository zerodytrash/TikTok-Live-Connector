import EulerStreamApiClient, { ClientConfiguration } from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';
import type { EulerApiClients } from '@/types/route';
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
 * cached and passed around together as an `EulerApiClients` bundle.
 */
export type SignConfig = Partial<ClientConfiguration> & { cachedInstances?: EulerApiClients };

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
export function createEulerClients(): EulerApiClients {
    const { cachedInstances, ...clientConfig } = { ...SignConfig };

    if (cachedInstances) {
        return cachedInstances;
    }

    SignConfig.cachedInstances = {
        tiktok: new TikTokApiSdk(clientConfig),
        tiktokLive: new EulerStreamApiClient(clientConfig)
    };

    return SignConfig.cachedInstances;

}

/**
 * Completes a bundle of Euler Stream API clients.
 *
 * - Nothing provided: the cached pair built from SignConfig.
 * - One client provided: the other is built from that client's configuration, so both use the
 *   same API key and base path.
 * - Both provided: used as they are.
 */
export function resolveEulerClients(provided: Partial<EulerApiClients> = {}): EulerApiClients {
    const { tiktok, tiktokLive } = provided;

    if (tiktok && tiktokLive) {
        return { tiktok, tiktokLive };
    }

    if (tiktokLive) {
        return { tiktok: new TikTokApiSdk(tiktokLive.configuration), tiktokLive };
    }

    if (tiktok) {
        return { tiktok, tiktokLive: new EulerStreamApiClient(tiktok.configuration) };
    }

    return createEulerClients();
}

/**
 * @deprecated Use `createEulerClients().tiktokLive`. The Euler Stream SDK is now two clients; see `EulerApiClients`.
 */
export function createEulerClient(): EulerStreamApiClient {
    return createEulerClients().tiktokLive;
}
