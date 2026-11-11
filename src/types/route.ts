import { WebcastHttpClient } from '@/lib/web/lib/http-client';
import EulerStreamApiClient from 'tiktok-live-api-sdk';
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
 * Makes calls to Euler Stream's API
 */
export type WebcastHttpEulerRouteArgs<T = {}> = WebcastHttpRouteArgs & {
    apiClient: EulerStreamApiClient,
    options?: EulerRouteRequestOptions
} & T

/**
 * Makes calls to Euler Stream's TikTok API (`tiktok-api-sdk`), e.g. request signing,
 * which is not part of the TikTok LIVE SDK
 */
export type WebcastHttpTikTokApiRouteArgs<T = {}> = WebcastHttpRouteArgs & {
    apiClient: TikTokApiSdk,
    options?: EulerRouteRequestOptions
} & T

/**
 * Combines the use of TikTok & Euler Stream APIs
 */
export type WebcastHttpCompositeRouteArgs<T = {}> = WebcastHttpEulerRouteArgs<T>;

export type HttpRoute<P, R> = (args: P) => Promise<R>
export type WrappedHttpRoute<P, R> = (args: P & { routeId: string }) => Promise<R>


