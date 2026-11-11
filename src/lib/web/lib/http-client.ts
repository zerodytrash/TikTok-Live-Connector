import got, { Got, Method } from 'got';
import { deserializeMessage } from '@/lib/ws/lib/proto-utils';
import WebcastCookieJar from '@/lib/web/lib/cookie-jar';
import { OAuthTokenSessionBundle, WebcastHttpClientRequestParams, WebcastMessage } from '@/types/client';
import { WebcastWebConfigDefaults } from '@/lib/web/defaults';
import { RouteConfig } from '@/lib/web/config';
import { isIP } from 'node:net';
import EulerStreamApiClient from 'tiktok-live-api-sdk';
import { SignTikTokUrlBodyMethodEnum, SignTikTokUrlResponse } from 'tiktok-api-sdk';
import { resolveEulerClients } from '@/lib/web/routes/euler/config';
import type { EulerApiClients } from '@/types/route';
import { WebcastGotHttpConfig } from '@/types/web';


export class WebcastHttpClient {

    // Public access state
    public oAuthSessionBundle: OAuthTokenSessionBundle | null = null;

    // HTTP Client Instance, protected to hint that you should be careful when accessing this
    protected readonly _gotInstance: Got;
    protected readonly _apiClients: EulerApiClients;
    protected readonly _webcastWebConfig: WebcastWebConfigDefaults;

    // Publicly accessible options
    public readonly clientParams: Record<string, string>;
    public readonly clientHeaders: Record<string, string>;
    public readonly cookieJar: WebcastCookieJar;

    /**
     * Instantiate a Webcast HTTP Client
     *
     * @param webcastWebConfig Randomized config for Webcast requests
     * @param apiClients Rarely needed override for the cached & lazy-loaded API clients. Either client may be
     * omitted; a missing one is built from the other's configuration
     * @param gotHttpConfig Rarely needed override for the Got HTTP library configuration
     */
    constructor(
        webcastWebConfig: WebcastWebConfigDefaults,
        apiClients?: Partial<EulerApiClients>,
        gotHttpConfig?: WebcastGotHttpConfig
    ) {

        // Pull anything we manage ourselves out of the got config so it doesn't end up frozen on got's defaults.
        const { headers: userHeaders, searchParams: userSearchParams, timeout, ...gotOptions } = gotHttpConfig || {};

        // Merge headers & params
        const cleanWebcastConfig = structuredClone(webcastWebConfig);
        cleanWebcastConfig.DEFAULT_HTTP_CLIENT_PARAMS = { ...cleanWebcastConfig.DEFAULT_HTTP_CLIENT_PARAMS, ...userSearchParams };
        cleanWebcastConfig.DEFAULT_HTTP_CLIENT_HEADERS = { ...cleanWebcastConfig.DEFAULT_HTTP_CLIENT_HEADERS, ...userHeaders };

        // Assign internally managed objects
        this.clientParams = cleanWebcastConfig.DEFAULT_HTTP_CLIENT_PARAMS;
        this.clientHeaders = cleanWebcastConfig.DEFAULT_HTTP_CLIENT_HEADERS;
        this.cookieJar = new WebcastCookieJar(webcastWebConfig);
        // Two SDK clients travel together: `tiktokLive` (tiktok-live-api-sdk) for the TikTok LIVE routes and
        // `tiktok` (tiktok-api-sdk) for request signing. A client that is not provided is built from the one
        // that is, so both share its API key and base path; with neither, the cached pair from SignConfig is used.
        this._apiClients = resolveEulerClients(apiClients);
        this._webcastWebConfig = cleanWebcastConfig;

        // Got instance: transport only. NO headers, NO searchParams in the defaults; those live on `this`.
        this._gotInstance = got.extend({

            // Base timeout, can be overridden
            timeout: {
                request: parseInt(process.env.TIKTOK_CLIENT_TIMEOUT || '10000')
            },

            // Generic options
            ...gotOptions,

            // Explicitly set as we handle this within the client itself
            // Must never be overridden
            searchParams: undefined,
            headers: undefined,
            cookieJar: this.cookieJar
        });

    }

    /**
     * Get the underlying API clients: `tiktok` (tiktok-api-sdk) and `tiktokLive` (tiktok-live-api-sdk)
     */
    public get apiClients(): EulerApiClients {
        return this._apiClients;
    }

    /**
     * @deprecated Use `apiClients.tiktokLive`.
     */
    public get apiClient(): EulerStreamApiClient {
        return this._apiClients.tiktokLive;
    }

    /**
     * Set the Room ID for the client
     *
     * @param roomId The client's Room ID
     */
    public set roomId(roomId: string) {
        this.clientParams.room_id = roomId;
    }

    /**
     * Get the Room ID for the client
     */
    public get roomId() {
        return (this.clientParams.room_id as string) || '';
    }

    /**
     * Issue an HTTP request, merging the per-call options with the live client state
     * (headers, search params, cookie jar) and optionally routing the URL through the
     * sign server first.
     *
     * - `host`: host portion of the request URL.
     * - `path`: path appended to the host.
     * - `searchParams`: merged on top of `clientParams`; per-call values win.
     * - `signRequest`: sign through `RouteConfig.fetchWebcastSignatureFromProvider` and honor the returned URL and User-Agent.
     * - `method`: HTTP method, defaulting to `GET`.
     * - `headers`: merged on top of `clientHeaders`; per-call values win.
     *
     * Other fields are forwarded to `got` (body, responseType, retry, etc.).
     */
    public async request(
        {
            host,
            path,
            searchParams,
            signRequest,
            method = 'GET',
            headers,
            ...extraOptions
        }: WebcastHttpClientRequestParams
    ) {

        // Merge live state from the client into per-call options. Per-call values win on key collision.
        const mergedHeaders: Record<string, string> = { ...this.clientHeaders, ...headers };
        const mergedParams: Record<string, string> = { ...this.clientParams, ...searchParams };

        let url: string = `${this.getBaseUrl(host)}/${path}?${new URLSearchParams(mergedParams)}`;

        // Sign the HTTP Request
        if (signRequest) {
            let signResponse: SignTikTokUrlResponse = await RouteConfig.fetchWebcastSignatureFromProvider(
                {
                    url,
                    method: method.toString().toUpperCase() as SignTikTokUrlBodyMethodEnum,
                    userAgent: mergedHeaders['User-Agent'] as string,
                    webClient: this,
                    apiClients: this._apiClients
                }
            );

            // Honour the signature
            if (signResponse.response?.signedUrl) {
                url = signResponse.response.signedUrl;
                if (signResponse.response.userAgent) {
                    mergedHeaders['User-Agent'] = signResponse.response.userAgent;
                }
            }

        }

        // Execute the request
        return this._gotInstance(
            url,
            {
                headers: mergedHeaders,
                method: method as Method,
                ...extraOptions
            }
        );

    }

    /**
     * Get HTML from TikTok website
     *
     * @param path Path to the HTML page
     * @param options Additional request options
     */
    public async getHtmlFromTikTokWebsite(
        path: string,
        options: Partial<WebcastHttpClientRequestParams> = {}
    ): Promise<string> {

        const fetchResponse = await this.request(
            {
                host: this._webcastWebConfig.TIKTOK_HOST_WEB,
                path: path,
                responseType: 'text',
                signRequest: false,
                ...options
            }
        );

        return fetchResponse.body as unknown as string;
    }

    /**
     * Get deserialized object from Webcast API
     *
     * @param path Path to the API endpoint
     * @param params Query parameters to be sent with the request
     * @param schemaName Schema name for deserialization
     * @param signRequest Whether to sign the request or not
     * @param options Additional request options
     */
    public async getDeserializedObjectFromWebcastApi<T extends keyof WebcastMessage>(
        path: string,
        params: Record<string, string>,
        schemaName: T,
        signRequest: boolean = false,
        options: Partial<WebcastHttpClientRequestParams> = {}
    ) {
        const fetchResponse = await this.request(
            {
                host: this._webcastWebConfig.TIKTOK_HOST_WEBCAST,
                path: 'webcast/' + path,
                searchParams: params,
                signRequest: signRequest,
                responseType: 'buffer',
                ...options
            }
        );

        return deserializeMessage(schemaName, fetchResponse.body as unknown as Buffer);
    }

    public async postJsonObjectToWebcastApi<T extends Record<string, any>>(
        path: string,
        params: Record<string, string>,
        data: Record<string, any>,
        signRequest: boolean = false,
        options: Partial<WebcastHttpClientRequestParams> = {}
    ): Promise<T> {

        const fetchResponse = await this.request(
            {
                host: this._webcastWebConfig.TIKTOK_HOST_WEBCAST,
                path: 'webcast/' + path,
                body: JSON.stringify(data),
                searchParams: params,
                responseType: 'json',
                signRequest: signRequest,
                method: 'POST',
                ...options,
                headers: {
                    'Content-Type': 'application/json; charset=UTF-8',
                    ...options.headers
                }
            }
        );

        return fetchResponse.body as unknown as T;
    }

    /**
     * Get JSON object from Webcast API
     *
     * @param path Path to the API endpoint
     * @param params Query parameters to be sent with the request
     * @param signRequest Whether to sign the request or not
     * @param options Additional request options
     */
    public async getJsonObjectFromWebcastApi<T extends Record<string, any>>(
        path: string,
        params: Record<string, string>,
        signRequest: boolean = false,
        options: Partial<WebcastHttpClientRequestParams> = {}
    ): Promise<T> {

        const fetchResponse = await this.request(
            {
                host: this._webcastWebConfig.TIKTOK_HOST_WEBCAST,
                path: 'webcast/' + path,
                searchParams: params,
                responseType: 'json',
                signRequest: signRequest,
                ...options
            }
        );

        return fetchResponse.body as unknown as T;
    }

    /**
     * Get JSON object from TikTok API
     *
     * @param path Path to the API endpoint
     * @param params Query parameters to be sent with the request
     * @param signRequest Whether to sign the request or not
     * @param options Additional request options
     */
    public async getJsonObjectFromTikTokApi<T extends Record<string, any>>(
        path: string,
        params: Record<string, string>,
        signRequest: boolean = false,
        options: Partial<WebcastHttpClientRequestParams> = {}
    ): Promise<T> {

        const fetchResponse = await this.request(
            {
                host: this._webcastWebConfig.TIKTOK_HOST_WEB,
                path: path,
                searchParams: params,
                responseType: 'json',
                signRequest: signRequest,
                ...options
            }
        );

        return fetchResponse.body as unknown as T;
    }

    /**
     * Determine if a host is secure
     *
     * @param host The host to check
     * @protected
     */
    protected isSecure(host: string): boolean {
        const { hostname } = new URL(host.includes('://') ? host : `http://${host}`);

        return (
            hostname === 'localhost' ||
            hostname === '[::1]' || // IPv6 loopback
            hostname === '::1' ||
            (isIP(hostname) === 4 && hostname.startsWith('127.')) // IPv4 loopback range
        );
    }

    /**
     * Get the base URL from a host, no trailing slash
     *
     * @param host The host to get a base URL for
     * @protected
     */
    protected getBaseUrl(host: string): string {
        return `http${this.isSecure(host) ? 's' : ''}://${host}`;
    }

}



