import EulerStreamApiClient, { ClientConfiguration } from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';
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
 * `tiktok-api-sdk` serves request signing, which is not part of the LIVE package.
 */
export type SignConfig = Partial<ClientConfiguration> & {
    cachedInstance?: EulerStreamApiClient,
    cachedTikTokApiInstance?: TikTokApiSdk
};

export const SignConfig: SignConfig = {
    basePath: process.env.SIGN_API_URL || 'https://api.eulerstream.com',
    apiKey: process.env.SIGN_API_KEY,
    baseOptions: {
        headers: { 'User-Agent': `tiktok-live-connector/${VERSION} ${process.platform}${ELECTRON_TOKEN}` },
        validateStatus: () => true
    },
    cachedInstance: undefined,
    cachedTikTokApiInstance: undefined
};

/**
 * Creates (or retrieves from cache) an instance of the Euler Stream API client configured with SignConfig.
 *
 * Should be a global singleton to avoid unnecessary re-instantiations and to allow for dynamic config changes (e.g. API key rotation).
 *
 */
export function createEulerClient(): EulerStreamApiClient {
    const { cachedInstance, cachedTikTokApiInstance, ...clientConfig } = { ...SignConfig };

    if (cachedInstance) {
        return cachedInstance;
    }

    SignConfig.cachedInstance = new EulerStreamApiClient(clientConfig);
    return SignConfig.cachedInstance;

}

/**
 * Creates (or retrieves from cache) an instance of the TikTok API client (`tiktok-api-sdk`) configured with SignConfig.
 *
 * Used for request signing. A global singleton for the same reasons as `createEulerClient`.
 *
 */
export function createTikTokApiClient(): TikTokApiSdk {
    const { cachedInstance, cachedTikTokApiInstance, ...clientConfig } = { ...SignConfig };

    if (cachedTikTokApiInstance) {
        return cachedTikTokApiInstance;
    }

    SignConfig.cachedTikTokApiInstance = new TikTokApiSdk(clientConfig);
    return SignConfig.cachedTikTokApiInstance;

}
