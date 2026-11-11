import { WebcastHttpClient } from '@/lib/web/lib/http-client';
import TikTokLiveApiSdk from 'tiktok-live-api-sdk';
import TikTokApiSdk from 'tiktok-api-sdk';

/**
 * Per-call options forwarded to the Euler Stream SDK (axios-shaped under the hood).
 * Typed loosely so the public surface doesn't pull in axios's declaration files.
 */
export type EulerRouteRequestOptions = Record<string, any>;

/**
 * Makes calls to TikTok directly
 */
export type WebcastHttpRouteArgs<T = {}> = {
    webClient: WebcastHttpClient
} & T

/**
 * The Euler Stream SDK clients, passed around together as one bundle.
 *
 * - `tiktok`: the general TikTok API (`tiktok-api-sdk`). Request signing lives here.
 * - `tiktokLive`: the TikTok LIVE API (`tiktok-live-api-sdk`). Rooms, creators, gifts and chat live here.
 */
export type TikTokApiClients = {
    tiktok: TikTokApiSdk,
    tiktokLive: TikTokLiveApiSdk
};

/**
 * The Euler Stream API key for the SDK clients: one key used by both clients, or one key per
 * client when they differ.
 */
export type TikTokApiKey = string | Record<keyof TikTokApiClients, string>;

/**
 * Makes calls to Euler Stream's API
 */
export type WebcastHttpEulerRouteArgs<T = {}> = WebcastHttpRouteArgs & {
    apiClients: TikTokApiClients,
    options?: EulerRouteRequestOptions
} & T

/**
 * Combines the use of TikTok & Euler Stream APIs
 */
export type WebcastHttpCompositeRouteArgs<T = {}> = WebcastHttpEulerRouteArgs<T>;

export type HttpRoute<P, R> = (args: P) => Promise<R>
export type WrappedHttpRoute<P, R> = (args: P & { routeId: string }) => Promise<R>


