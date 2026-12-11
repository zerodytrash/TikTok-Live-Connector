import {
  AlreadyConnectedError,
  AlreadyConnectingError,
  ConnectCancelledError,
  ConnectTimeoutError,
  InvalidResponseError,
  UserOfflineError
} from '@/types/errors';
import { EventEmitter } from 'node:events';
import { createWebSocketProvider, WebcastWebSocketClient } from '@/lib/ws/lib/ws-client';
import {
  DecodedData,
  DecodedWebcastPushFrame,
  RoomGiftInfo,
  RoomInfo,
  TikTokLiveConnectionBundledAuthOptions,
  TikTokLiveConnectionMutableOptions,
  TikTokLiveConstructorConnectionOptions,
  WebSocketParams
} from '@/types/client';
import { validateAndNormalizeUniqueId } from '@/lib/ws/lib/proto-utils';
import {
  ConnectState,
  ControlEvent,
  TikTokLiveConnectionState,
  WebcastEvent,
  WebcastEventMap,
  WebcastTypedClient
} from '@/types/events';
import { ControlAction, EnvelopeBusinessType, ProtoMessageFetchResult } from 'tiktok-live-proto/v3';
import { WebcastRoomChatRouteResponse } from 'tiktok-live-api-sdk';
import type { TikTokApiClients } from '@/types/route';
import { WebcastHttpClient } from '@/lib/web/lib/http-client';
import { EulerFetchRoute, RoomInfoResponse } from '@/lib/web/routes';
import { HandleError } from '@/lib/client/utilities';
import { getRandomPresets, getWebConfig, RouteConfig } from '@/lib/web/config';
import WebcastCookieJar from '@/lib/web/lib/cookie-jar';
import { GetWebConfigParams, WebSocketDynamicParams } from '@/types/web';
import { RoomGiftsResponse } from '@/lib/web/routes/base/fetch-room-gifts';
import { getWebSocketConfigDefaults } from '@/lib/ws';
import { SignConfig } from '@/lib/web/routes/euler/config';
import path from 'node:path';
import type { ClientOptions } from 'ws';
import { prepareNodeLocalConnection, isRateLimited, fetchLocalRoomId, fetchLocalIsLive } from '@/lib/web/lib/local-signer';

export { HandleError } from './utilities';

export class TikTokLiveConnection extends (EventEmitter as WebcastTypedClient) {

  // Mutable options
  public readonly options: TikTokLiveConnectionMutableOptions;

  // Managed references
  protected _webClient: WebcastHttpClient;
  protected _wsClientInstance: WebcastWebSocketClient | null = null;
  protected _wsClientProvider: (params: WebSocketDynamicParams) => WebcastWebSocketClient;
  protected _devicePresets: GetWebConfigParams;
  protected _roomInfo: RoomInfo | null = null;
  protected _availableGifts: RoomGiftsResponse | null = null;
  protected _connectState: ConnectState = ConnectState.DISCONNECTED;

  // The in-flight connection attempt, and whether disconnect() asked for it to be cancelled
  protected _connectAttempt: Promise<void> | null = null;
  protected _connectCancelled: boolean = false;
  private _localSigningAbort?: AbortController;
  private readonly _localWsOptions?: ClientOptions;
  private readonly _localWsConfig: ReturnType<typeof getWebSocketConfigDefaults>;

  /**
   * Create a new TikTokLiveConnection instance.
   *
   * @param uniqueId TikTok username (with or without leading `@`, or a full `https://www.tiktok.com/@user/live` URL).
   * @param options Optional connection options.
   * @param options.signingMode Existing provider flow (`default`), local-only (`local`), or local with one provider fallback (`local-fallback`). Local modes require Node 22.11+ and anonymous web WebSockets.
   * @param options.localSigningCacheDirectory Local SDK cache, default `.cache/tiktok-live-signer` relative to the working directory.
   * @param options.apiKey Optional Euler Stream API key: one key for both SDK clients, or `{ tiktok, tiktokLive }` when each client has its own. Written to the global `SignConfig.apiKey` before the HTTP client is created. Does not rebuild already cached provider clients; an explicit `apiClients` uses its own configuration.
   * @param options.apiClients Optional pre-built Euler Stream API clients (`tiktok`, `tiktokLive`). Take precedence over `apiKey`.
   * @param options.session Authenticated session bundle. `session.cookie` seeds the cookie jar; `session.oAuthToken` is stored for provider routes that support it. Authenticated WebSocket types require cookies.
   * @param options.authenticateWs Forward session cookies to the signing provider and include them in the final WebSocket headers. Requires a cookie session and provider host allowlisting. OAuth is not forwarded by the default signing route.
   * @param options.useMobile Use the mobile WebSocket flow. Requires `authenticateWs: true` and `session.cookie`; connecting with `useMobile` but without `authenticateWs` throws a `TypeError`. Defaults to false.
   * @param options.processInitialData Decode and emit the message batch returned in the initial sign response. Defaults to true.
   * @param options.fetchRoomInfoOnConnect Fetch room info during connect, throwing `UserOfflineError` if the streamer is not live. Defaults to true.
   * @param options.enableExtendedGiftInfo Fetch the room gift list during connect so `WebcastGiftMessage` events carry an `extendedGiftInfo` field. A failed fetch is reported through the `error` event and does not fail the connection. Defaults to false.
   * @param options.clientPresets Pre-built device, screen, and location presets. Defaults to `getRandomPresets()`, whose randomization is controlled by the `RANDOMIZE_TIKTOK_*` environment variables.
   * @param options.webClientOptions Extra `got` options applied to the HTTP client. Headers and search params are merged with the defaults, and `timeout` fields override the default request timeout (`TIKTOK_CLIENT_TIMEOUT`).
   * @param options.wsClientOptions Extra `ws` options applied to the WebSocket client.
   * @param options.webConfigOverrides Partial overrides for the resolved `WebcastWebConfigDefaults` used by the HTTP client.
   * @param options.wsConfigOverrides Partial overrides for the resolved `WebcastWebSocketConfigDefaults` used by the WebSocket client.
   */
  constructor(
    public readonly uniqueId: string,
    options: TikTokLiveConstructorConnectionOptions = {}
  ) {
    super();

    // Clean the Unique ID
    this.uniqueId = validateAndNormalizeUniqueId(uniqueId);

    this.validateSigningOptions(options);

    // Extract mutable options
    this.options = {
      processInitialData: options.processInitialData ?? true,
      fetchRoomInfoOnConnect: options.fetchRoomInfoOnConnect ?? true,
      enableExtendedGiftInfo: options.enableExtendedGiftInfo ?? false,
      authenticateWs: options.authenticateWs,
      useMobile: options.useMobile,
      ...(options.signingMode !== undefined ? { signingMode: options.signingMode } : {}),
      ...(options.localSigningCacheDirectory !== undefined ? { localSigningCacheDirectory: options.localSigningCacheDirectory } : {})
    };

    // Set the API key globally if provided. `signApiKey` is the deprecated name of `apiKey`.
    const apiKey = options.apiKey ?? options.signApiKey;
    if (apiKey) {
      SignConfig.apiKey = apiKey;
    }

    // Generate the webcast config
    this._devicePresets = options.clientPresets ?? getRandomPresets();
    const webcastWebConfig = { ...getWebConfig(this._devicePresets), ...options.webConfigOverrides };

    // Handle passed initial cookie data
    if (options.session?.cookie) {
      webcastWebConfig.DEFAULT_HTTP_CLIENT_HEADERS['Cookie'] = WebcastCookieJar.serializeCookieSessionBundle(
        webcastWebConfig,
        options.session.cookie
      );
    }

    // Instantiate the Web Client
    this._webClient = new WebcastHttpClient(
      webcastWebConfig,
      options.apiClients,
      options.webClientOptions
    );

    // Handle OAuth Session inclusion
    if (options.session?.oAuthToken) {
      this._webClient.oAuthSessionBundle = options.session.oAuthToken;
    }

    // Generate websocket config
    const webcastWebSocketConfig = { ...getWebSocketConfigDefaults(this._devicePresets), ...options.wsConfigOverrides };
    this._localWsConfig = webcastWebSocketConfig;
    this._localWsOptions = options.wsClientOptions;

    // Create the client provider, immutable
    this._wsClientProvider = createWebSocketProvider(
      webcastWebSocketConfig,
      options.wsClientOptions
    );

    this.setDisconnected();
  }

  /**
   * Get the current Web Client instance
   */
  public get webClient(): WebcastHttpClient {
    return this._webClient;
  }

  /**
   * Get an instance of the underlying API Client
   */
  public get apiClients(): TikTokApiClients {
    return this._webClient.apiClients;
  }

  /**
   * Get the current WebSocket client instance. Will be `null` if not connected.
   */
  public get wsClient(): WebcastWebSocketClient | null {
    return this._wsClientInstance;
  }

  /**
   * Set the connection state to disconnected
   * @protected
   */
  protected setDisconnected() {
    this._connectState = ConnectState.DISCONNECTED;
    this._roomInfo = null;
    this._availableGifts = null;

    // Reset the client parameters
    this.clientParams.cursor = '';
    this.clientParams.room_id = '';
    this.clientParams.internal_ext = '';
  }

  /**
   * Get the current Room Info
   */
  public get roomInfo(): any {
    return this._roomInfo;
  }

  /**
   * Get the available gifts
   */
  public get availableGifts() {
    return this._availableGifts;
  }

  /**
   * Get the current connection state
   */
  public get isConnecting() {
    return this._connectState === ConnectState.CONNECTING;
  }

  /**
   * Check if the connection is established
   */
  public get isConnected() {
    return this._connectState === ConnectState.CONNECTED;
  }

  /**
   * Get the current client parameters
   */
  public get clientParams() {
    return this.webClient.clientParams;
  }

  /**
   * Get the current room ID
   */
  public get roomId(): string {
    return this.webClient.roomId;
  }


  /**
   * Get the current connection state including the cached room info and all available gifts
   * (if `enableExtendedGiftInfo` option enabled)
   */
  public get state(): TikTokLiveConnectionState {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      roomId: this.roomId,
      roomInfo: this.roomInfo,
      availableGifts: this.availableGifts
    };
  }

  /**
   * Connects to the live stream of the specified streamer
   *
   * @param roomId Room ID to connect to. If not specified, the room ID will be retrieved from the TikTok API
   * @returns The current connection state
   */
  async connect(roomId?: string): Promise<TikTokLiveConnectionState> {

    switch (this._connectState) {
      case ConnectState.CONNECTED:
        throw new AlreadyConnectedError('Already connected!');

      case ConnectState.CONNECTING:
        throw new AlreadyConnectingError('Already connecting!');

      default:
      case ConnectState.DISCONNECTED:
        try {
          this._connectState = ConnectState.CONNECTING;
          this._connectCancelled = false;
          this._connectAttempt = this._connect(roomId);
          await this._connectAttempt;
          this._connectState = ConnectState.CONNECTED;
          this.emit(ControlEvent.CONNECTED, this.state);
          return this.state;
        } catch (err) {
          const cancelled = this._connectCancelled;
          this.setDisconnected();

          // A cancellation is the caller's own doing, so it is not reported through the error event
          if (cancelled) {
            throw new ConnectCancelledError('The connection attempt was cancelled by disconnect().');
          }

          this.handleError(err, 'Error while connecting');
          throw err;
        } finally {
          this._connectAttempt = null;
          this._connectCancelled = false;
        }
    }
  }

  /**
   * Connects to the live stream of the specified streamer
   *
   * @param roomId Room ID to connect to. If not specified, the room ID will be retrieved from the TikTok API
   * @protected
   */
  protected async _connect(roomId?: string): Promise<void> {
    this.validateSigningOptions(this.options);
    if (!this.options.signingMode || this.options.signingMode === 'default') {
      return this._connectWithProvider(roomId);
    }

    const controller = this._localSigningAbort = new AbortController();
    try {
      // Discovery errors must not turn into provider signing attempts.
      roomId ||= this.roomId || await this.fetchRoomId();
      this.throwIfConnectCancelled();
      this.webClient.roomId = roomId;
      try {
        await this._connectLocal(roomId, controller.signal);
        this.throwIfConnectCancelled();
      } catch (error) {
        this.throwIfConnectCancelled();
        if (controller.signal.aborted || error instanceof UserOfflineError || isRateLimited(error)
          || this.options.signingMode !== 'local-fallback') throw error;
        await this._connectWithProvider(roomId);
        this.throwIfConnectCancelled();
      }
    } finally {
      if (this._localSigningAbort === controller) this._localSigningAbort = undefined;
    }
  }

  private validateSigningOptions(options: TikTokLiveConnectionMutableOptions | TikTokLiveConstructorConnectionOptions): void {
    const mode = options.signingMode ?? 'default';
    if (!['default', 'local', 'local-fallback'].includes(mode)) throw new TypeError('Invalid signingMode.');
    if (mode === 'default') return;
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 11)) throw new TypeError('Local signing requires Node.js 22.11 or newer.');
    if (options.useMobile) throw new TypeError('Local signing only supports web WebSockets.');
    if (options.authenticateWs) throw new TypeError('Local signing uses an anonymous guest identity; authenticateWs is unsupported.');
  }

  protected async _connectLocal(roomId: string, signal: AbortSignal): Promise<void> {
    if (this.options.fetchRoomInfoOnConnect) {
      this._roomInfo = await this.fetchRoomInfo(roomId);
      if (this._roomInfo?.data?.status === 4) throw new UserOfflineError("The requested user isn't online :(");
    }
    signal.throwIfAborted();
    const prepared = await prepareNodeLocalConnection(roomId, {
      signal,
      cacheDirectory: path.resolve(this.options.localSigningCacheDirectory ?? '.cache/tiktok-live-signer'),
    });
    signal.throwIfAborted();
    // A provider scoped to this attempt preserves the exact signed query and identity.
    // The original provider stays available for fallback and future connections.
    const provider = () => new WebcastWebSocketClient({
      ...this._localWsConfig,
      roomId,
      baseUrl: prepared.baseUrl,
      DEFAULT_WS_CLIENT_PARAMS: {} as typeof this._localWsConfig.DEFAULT_WS_CLIENT_PARAMS,
      DEFAULT_WS_CLIENT_PARAMS_APPEND_PARAMETER: prepared.query,
      DEFAULT_WS_CLIENT_HEADERS: { 'User-Agent': prepared.userAgent },
      TIKTOK_HOST_WS: new URL(prepared.baseUrl).hostname,
      wsParams: {} as WebSocketParams,
      wsHeaders: { Cookie: prepared.cookie, 'User-Agent': prepared.userAgent, Origin: 'https://www.tiktok.com' },
    }, this._localWsOptions);
    await this.setupWebsocket(prepared.baseUrl, {} as WebSocketParams, roomId, provider);
  }

  protected async _connectWithProvider(roomId?: string): Promise<void> {
    roomId ||= this.roomId || await this.fetchRoomId();
    this.throwIfConnectCancelled();
    this.webClient.roomId = roomId;

    if (this.options?.fetchRoomInfoOnConnect) {
      this._roomInfo = await this.fetchRoomInfo();
      if (this._roomInfo?.data?.status === 4) {
        throw new UserOfflineError('The requested user isn\'t online :(');
      }
      this.throwIfConnectCancelled();
    }

    // Gift metadata is optional enrichment, so a failed fetch must not fail the connection.
    // fetchAvailableGifts() caches the list itself and reports a failure through the error event.
    if (this.options?.enableExtendedGiftInfo) {
      await this.fetchAvailableGifts().catch(() => undefined);
      this.throwIfConnectCancelled();
    }

    let bundledOptions: TikTokLiveConnectionBundledAuthOptions;

    if (this.options.useMobile && !this.options.authenticateWs) {
      throw new TypeError('Mobile WebSocket requires authenticateWs=true!');
    }

    if (this.options.authenticateWs) {

      const cookieBundle = await this.webClient.cookieJar.getSessionBundle();
      const oauthBundle = this.webClient.oAuthSessionBundle;

      if (!cookieBundle && !oauthBundle) {
        throw new TypeError('A cookie or OAuth bundle is required to use the authenticated WebSocket!');
      }

      bundledOptions = {
        authenticateWs: true,
        useMobile: this.options.useMobile,
        session: {
          oAuthToken: oauthBundle!,
          cookie: cookieBundle!
        }
      };

    } else {

      bundledOptions = {
        authenticateWs: false,
        useMobile: false
      };
    }

    const {
      fetchResult: protoMessageFetchResult,
      fetchResultCookieHeader,
      fetchResultRoomId
    } = await RouteConfig.fetchSignedWebSocketFromProvider({
      webClient: this._webClient,
      apiClients: this.apiClients,
      roomId: roomId,
      cursor: this.clientParams.cursor,
      ...bundledOptions
    });

    this.throwIfConnectCancelled();

    await this.webClient.cookieJar.processSetCookieHeader(fetchResultCookieHeader);

    if (fetchResultRoomId) {
      this.webClient.roomId = roomId = fetchResultRoomId;
    }

    // <Optional> Process the initial data
    if (this.options?.processInitialData) {
      await this.processProtoMessageFetchResult(protoMessageFetchResult);
      this.throwIfConnectCancelled();
    }

    // If we didn't receive a cursor
    if (!protoMessageFetchResult.cursor) {
      throw new InvalidResponseError({ routeId: EulerFetchRoute.FETCH_SIGNED_WEBSOCKET }, 'Missing cursor in initial fetch response.');
    }

    // Update client parameters
    this.clientParams.cursor = protoMessageFetchResult.cursor;
    this.clientParams.internal_ext = protoMessageFetchResult.internalExt;

    // Connect to the WebSocket
    const wsParams: WebSocketParams = {
      compress: 'gzip',
      room_id: this.roomId,
      internal_ext: protoMessageFetchResult.internalExt,
      cursor: protoMessageFetchResult.cursor
    };

    // Filter for only defined params, like web does
    for (const [key, value] of Object.entries(protoMessageFetchResult.routeParams || {})) {
      if (value) wsParams[key] = value;
    }

    // Create the WebSocket client
    return this.setupWebsocket(
      protoMessageFetchResult.pushServer,
      wsParams,
      roomId
    );
  }

  /**
   * Throws if disconnect() was called during the current connection attempt
   * @protected
   */
  protected throwIfConnectCancelled(): void {
    if (this._connectCancelled) {
      throw new ConnectCancelledError('The connection attempt was cancelled by disconnect().');
    }
  }

  /**
   * Disconnects the connection to the live stream.
   *
   * If a connection attempt is still in progress, it is cancelled: the pending `connect()` rejects with
   * `ConnectCancelledError`, and this promise resolves once that attempt has stopped. A request that is already
   * in flight is allowed to finish first, so this can take as long as that request.
   */
  async disconnect(): Promise<void> {

    if (this.isConnecting) {
      this._connectCancelled = true;
      this._localSigningAbort?.abort();

      // Abort a WebSocket handshake that is still in flight
      this._wsClientInstance?.terminate();

      await this._connectAttempt?.catch(() => undefined);
      return;
    }

    const wsClient = this._wsClientInstance;
    if (!this.isConnected || !wsClient) {
      this.setDisconnected();
      return;
    }

    await new Promise<void>((resolve) => {
      const onClose = () => {
        clearTimeout(forceTerminate);
        resolve();
      };
      const forceTerminate = setTimeout(() => {
        wsClient.terminate();
      }, parseInt(process.env.WS_DISCONNECT_TIMEOUT_MS || '2000'));
      wsClient.once('close', onClose);
      wsClient.close();
    });
  }

  /**
   * Fetch the room ID from the TikTok API
   *
   * @param uniqueId Optional unique ID to use instead of the current one
   */
  @HandleError('Failed to retrieve Room ID from all sources.')
  public async fetchRoomId(uniqueId: string = this.uniqueId): Promise<string> {
    if (this.options.signingMode && this.options.signingMode !== 'default') {
      return this._webClient.roomId = await fetchLocalRoomId(this.webClient, uniqueId);
    }
    this._webClient.roomId = await RouteConfig.fetchRoomIdComposite(
      {
        uniqueId,
        webClient: this.webClient,
        apiClients: this.apiClients
      }
    );
    return this._webClient.roomId;
  }

  /**
   * Fetch whether the streamer is currently live
   */
  @HandleError('Failed to retrieve live status from all sources.')
  public async fetchIsLive(uniqueId: string = this.uniqueId): Promise<boolean> {
    if (this.options.signingMode && this.options.signingMode !== 'default') {
      return fetchLocalIsLive(this.webClient, uniqueId);
    }
    return RouteConfig.fetchIsLiveComposite(
      {
        uniqueId: uniqueId,
        webClient: this.webClient,
        apiClients: this.apiClients
      }
    );
  }

  /**
   * Get the current room info (including streamer info, room status and statistics)
   * @returns Promise that will be resolved when the room info has been retrieved from the API
   */
  @HandleError('Failed to fetch room info.')
  public async fetchRoomInfo(roomId: string = this.roomId): Promise<RoomInfoResponse> {

    if (!roomId) {
      roomId = await this.fetchRoomId();
    }

    this._roomInfo = await RouteConfig.fetchRoomInfo({ roomId: roomId, webClient: this.webClient });
    return this._roomInfo;
  }

  /**
   * Get the available gifts in the current room and cache them on `availableGifts`
   * @param roomId Room ID to fetch gifts for. If not specified, the current room ID is used, or it is resolved first.
   * @returns Promise that will be resolved when the available gifts have been retrieved from the API
   */
  @HandleError('Failed to fetch room gifts.')
  public async fetchAvailableGifts(roomId: string = this.roomId): Promise<RoomGiftInfo> {

    if (!roomId) {
      roomId = await this.fetchRoomId();
    }

    this._availableGifts = await RouteConfig.fetchRoomGifts(
      {
        roomId: roomId,
        webClient: this.webClient
      }
    );
    return this._availableGifts;
  }

  /**
   * Send a message to a TikTok LIVE Room
   *
   * @param content Message content to send to the stream
   * @param roomId Target room ID. If not specified, the message will be sent to the currently connected room. Note that a room ID is required to send a message, so if you're not currently connected to a room you must specify a room ID.
   */
  @HandleError('Failed to send message.')
  public async sendMessage(content: string, roomId = this.roomId): Promise<WebcastRoomChatRouteResponse> {

    return RouteConfig.sendRoomChatFromProvider(
      {
        content,
        roomId,
        webClient: this.webClient,
        apiClients: this.apiClients
      }
    );

  }

  /**
   * Set up the WebSocket connection
   *
   * @param wsUrl WebSocket URL
   * @param wsParams WebSocket parameters
   * @param roomId The room ID to connect to with the WebSocket client
   * @returns Promise that will be resolved when the WebSocket connection is established
   * @protected
   */
  protected async setupWebsocket(
    wsUrl: string,
    wsParams: WebSocketParams,
    roomId: string,
    provider = this._wsClientProvider
  ): Promise<void> {

    const localAttempt = provider !== this._wsClientProvider;

    const cookie = this.options.authenticateWs ?
      await this.webClient.cookieJar.getCookieString() :
      await this.webClient.cookieJar.getAnonymousCookieString();

    this.throwIfConnectCancelled();

    // Create the WebSocket
    const wsClient = this._wsClientInstance = provider(
      {
        roomId: roomId,
        baseUrl: wsUrl,
        wsParams: wsParams,
        wsHeaders: {
          Cookie: cookie
        }
      }
    );

    // Create the connect promise
    const connectPromise = new Promise<void>((resolve, reject) => {

      const onConnectTimeout = () => {
        // Kill the connection attempt
        this._wsClientInstance?.close(1000);

        if (this._wsClientInstance === wsClient) {
          this._wsClientInstance = null;
        }

        reject(new ConnectTimeoutError('Timed out whilst connecting to WebSocket'));
      };

      const onConnectError = (err: Error) => {
        if (this._wsClientInstance === wsClient) {
          this._wsClientInstance = null;
        }
        clearTimeout(connectTimeout);
        reject(err);
      };

      const onUnexpectedResponse = (_, res) => {
        clearTimeout(connectTimeout);

        if (this._wsClientInstance === wsClient) {
          this._wsClientInstance = null;
        }

        const error = new Error(`Error connecting to WebSocket with message: ${res.headers?.['handshake-msg'] || 'N/A'}`);
        reject(localAttempt ? Object.assign(error, {
          statusCode: res.statusCode, retryAfter: res.headers?.['retry-after'],
        }) : error);

        // ws leaves the request open when this event has a listener, so abort it here. That destroys the
        // socket and fires 'error' then 'close', which the handlers above use to deregister everything.
        wsClient.terminate();
      };

      // Note: Fires AFTER the 'error' event, so this is where we deregister events.
      const onConnectClose = () => {
        clearTimeout(connectTimeout);
        wsClient.removeAllListeners();
        if (localAttempt) {
          if (this._wsClientInstance === wsClient) this._wsClientInstance = null;
          reject(new Error('WebSocket closed before connecting.'));
        }
      };

      const onConnectOpen = () => {
        clearTimeout(connectTimeout);

        wsClient.removeListener('open', onConnectOpen);
        wsClient.removeListener('error', onConnectError);
        wsClient.removeListener('close', onConnectClose);
        wsClient.removeListener('unexpected-response', onUnexpectedResponse);

        // Start piping errors to the error handler
        // Resolve successfully
        resolve();
      };

      const connectTimeout = setTimeout(
        onConnectTimeout,
        parseInt(process.env.WS_CONNECT_TIMEOUT_MS || '20000')
      );

      wsClient.once('error', onConnectError);
      wsClient.once('open', onConnectOpen);
      wsClient.once('close', onConnectClose);
      wsClient.once('unexpected-response', onUnexpectedResponse);

    });

    // Eagerly start piping presumptively to prevent race conditions & handle pre-connect info
    wsClient.on('protoMessageFetchResult', this.processProtoMessageFetchResult.bind(this));
    wsClient.on('imEnteredRoom', (data: DecodedWebcastPushFrame) => this.emit(ControlEvent.ENTER_ROOM, data));
    wsClient.on('webSocketData', (data: Uint8Array) => {
      // Emitted from the client's un-awaited message handler, so a throwing listener must be caught here
      try {
        this.emit(ControlEvent.WEBSOCKET_DATA, data);
      } catch (ex) {
        this.handleError(ex, 'Failed to process WebSocket data');
      }
    });
    wsClient.on('messageDecodingFailed', (err: any) => this.handleError(err, 'Websocket message decoding failed'));

    // Now wait for the promise
    // If the promise rejects, the below code won't be executed and the error will be handled in the catch block of the connect() method
    try {
      await connectPromise;
    } catch (error) {
      if (!localAttempt) throw error;
      // Reap a failed handshake before a possible local-to-provider fallback.
      if (wsClient.readyState !== wsClient.CLOSED) {
        await new Promise<void>(resolve => {
          wsClient.once('close', () => resolve());
          wsClient.terminate();
        });
      }
      if (this._wsClientInstance === wsClient) this._wsClientInstance = null;
      throw error;
    }

    // Handle onError when it occurs post-connect
    wsClient.on('error', (e) => {
      this.handleError(e, 'WebSocket Error after connecting');
    });

    // Handle onClose post-connect
    wsClient.on('close', (code, reason) => {
      wsClient.removeAllListeners();

      if (this._wsClientInstance === wsClient) {
        this._wsClientInstance = null;
      }

      this.setDisconnected();
      this.emit(ControlEvent.DISCONNECTED, { code, reason: reason.toString() });
    });

    // Switch into the room officially
    wsClient.switchRooms(roomId);
    this.emit(ControlEvent.WEBSOCKET_CONNECTED, wsClient);

  }

  protected async processProtoMessageFetchResult(protoMessageFetchResult: ProtoMessageFetchResult): Promise<void> {

    for (const message of protoMessageFetchResult.messages) {

      if (!message.decodedData) {
        continue;
      }

      // Emit the decoded data, then process & emit it depending on the message type. Both run listeners, and
      // this method is called as an un-awaited event handler, so an error thrown by a listener must be caught
      // here or it becomes an unhandled rejection.
      try {
        this.emit(
          ControlEvent.DECODED_DATA,
          message.method,
          message.decodedData,
          message.payload
        );

        await this.processDecodedData(message.decodedData);
      } catch (ex) {
        this.handleError(ex, 'Failed to process decoded data');
      }

    }

  }

  protected async processDecodedData({ data, type }: DecodedData): Promise<boolean | void> {

    // Emit a decoded data event
    switch (type) {

      case 'WebcastSocialMessage':
        if (data.common?.displayText?.key?.includes('follow')) {
          return this.emit(WebcastEvent.FOLLOW, data);
        }

        if (data.common?.displayText?.key?.includes('share')) {
          return this.emit(WebcastEvent.SHARE, data);
        }

        // First, emit the raw social message
        return this.emit(WebcastEvent.SOCIAL, data);

      case 'WebcastControlMessage':

        // Send raw message
        this.emit(WebcastEvent.CONTROL_MESSAGE, data);

        if (data.action === ControlAction.CONTROL_ACTION_STREAM_ENDED || data.action === ControlAction.CONTROL_ACTION_STREAM_SUSPENDED) {
          this.emit(WebcastEvent.STREAM_END, { action: data.action });

          // A control message in the initial batch arrives while connect() is still running. disconnect() would
          // then wait for that same attempt, so only disconnect once a connection exists.
          if (!this.isConnecting) {
            await this.disconnect();
          }
        }

        return;

      case 'WebcastGiftMessage':

        // Add extended gift info if available. The decoded gift id is a string (int64), while the gift list
        // JSON carries a number, so compare them as strings.
        if (Array.isArray(this.availableGifts) && data.giftId) {
          data.extendedGiftInfo = this.availableGifts.find((x) => String(x.id) === String(data.giftId));
        }

        return this.emit(WebcastEvent.GIFT, data);
      case 'WebcastBarrageMessage': {
        const displayTypes = [data.content?.key, data.commonBarrageContent?.key]
          .filter((v): v is string => typeof v === 'string' && v.length > 0)
          .map((v) => v.toLowerCase());

        if (displayTypes.some((v) => v.includes('ttlive_superfan_commentnotif_superfanjoined'))) {
          this.emit(WebcastEvent.SUPER_FAN_JOIN, data);
        } else if (displayTypes.some((v) => v.includes('ttlive_superfan'))) {
          this.emit(WebcastEvent.SUPER_FAN, data);
        }

        return this.emit(WebcastEvent.BARRAGE, data);
      }
      case 'WebcastEnvelopeMessage':
        if (
          data.common?.displayText?.key?.toLowerCase().includes('ttlive_superfanbox')
          || (data.envelopeInfo?.businessType as number) === EnvelopeBusinessType.SUPER_FAN_BOX
        ) {
          this.emit(WebcastEvent.SUPER_FAN_BOX, data);
        }

        return this.emit(WebcastEvent.ENVELOPE, data);
      default:

        // Handle all other events
        const basicEvent = WebcastEventMap[type];
        return basicEvent && this.emit(basicEvent, data);

    }

  }

  /**
   * Handle the error event
   *
   * @param exception Exception object
   * @param info Additional information about the error
   * @protected
   */
  protected handleError(exception: Error, info: string): void {
    if (this.listenerCount(ControlEvent.ERROR) < 1) {
      return;
    }

    this.emit(ControlEvent.ERROR, { info, exception });
  }

  /**
   * Wait until the streamer is live
   *
   * @param seconds Number of seconds to wait before checking if the streamer is live again
   * @param abortSignal Process will keep checking if the streamer is live every `seconds` seconds until the streamer is live or the abort signal is triggered
   *
   */
  public async waitUntilLive(
    seconds: number = 60,
    abortSignal?: AbortSignal
  ): Promise<void> {
    seconds = Math.max(30, seconds);

    return new Promise<void>((resolve, reject) => {

      if (abortSignal?.aborted) {
        return reject(abortSignal.reason);
      }

      let timer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        if (timer !== undefined) clearTimeout(timer);
        abortSignal?.removeEventListener('abort', onAbort);
      };

      const onAbort = () => {
        cleanup();
        reject(abortSignal!.reason);
      };

      const check = async () => {
        try {
          const isLive = await this.fetchIsLive();
          if (abortSignal?.aborted) return; // abort handler already rejected
          if (isLive) {
            cleanup();
            resolve();
            return;
          }
          timer = setTimeout(check, seconds * 1000);
        } catch (err) {
          if (abortSignal?.aborted) return;
          cleanup();
          reject(err);
        }
      };

      abortSignal?.addEventListener('abort', onAbort, { once: true });
      check();
    });
  }


}
