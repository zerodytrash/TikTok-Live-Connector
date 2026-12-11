import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { WebcastHttpClient } from './http-client';
import { RouteConfig } from '@/lib/web/config';
import { IsLiveRouteConfig } from '@/lib/web/routes/composite/fetch-is-live';
import { RoomIdRouteConfig } from '@/lib/web/routes/composite/fetch-room-id';
import { InvalidResponseCompositeError, InvalidResponseError, UserOfflineError } from '@/types/errors';

const SDK_URL = 'https://sf16-website-login.neutral.ttwstatic.com/obj/tiktok_web_login_static/webmssdk/1.0.0.388/webmssdk.js';
const SDK_DIGEST = 'dee22566273d398e074df6db40f39cfd827f6b8efd6fc382de03c44c501299ac';
const SDK_LIMIT = 8 * 1024 * 1024;
const SOCKET_ENDPOINT = 'wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/ws_reuse_supplement/';
export const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** A browser surface for the pinned SDK. This function is serialized into the signer VM. */
function installLocalBrowser(settings: { cookie: string; userAgent: string }): void {
    const noop = () => {};
    type BrowserEvent = { type: string; [key: string]: unknown };
    type BrowserListener = (event: BrowserEvent) => void;
    const listeners = new WeakMap<object, Map<string, Set<BrowserListener>>>();
    class EventTarget {
        addEventListener(type: string, callback: BrowserListener) {
            if (typeof callback !== 'function') return;
            const map = listeners.get(this) || new Map();
            const callbacks = map.get(type) || new Set();
            callbacks.add(callback);
            map.set(type, callbacks);
            listeners.set(this, map);
        }
        removeEventListener(type: string, callback: BrowserListener) {
            listeners.get(this)?.get(type)?.delete(callback);
        }
        dispatchEvent(event: BrowserEvent) {
            for (const callback of listeners.get(this)?.get(event.type) || []) callback.call(this, event);
            return true;
        }
    }
    class Storage {
        private values = new Map<string, string>();
        get length() {
            return this.values.size;
        }
        key(index: number) {
            return [...this.values.keys()][index] ?? null;
        }
        getItem(key: string) {
            return this.values.get(String(key)) ?? null;
        }
        setItem(key: string, value: string) {
            this.values.set(String(key), String(value));
        }
        removeItem(key: string) {
            this.values.delete(String(key));
        }
        clear() {
            this.values.clear();
        }
    }
    class Headers {
        private fields = new Map<string, string>();
        constructor(initial: Record<string, string> | Headers = {}) {
            if (initial instanceof Headers) initial.forEach((value, key) => this.set(key, value));
            else for (const [key, value] of Object.entries(initial)) this.set(key, value);
        }
        set(key: string, value: string) {
            this.fields.set(key.toLowerCase(), String(value));
        }
        get(key: string) {
            return this.fields.get(key.toLowerCase()) ?? null;
        }
        has(key: string) {
            return this.fields.has(key.toLowerCase());
        }
        delete(key: string) {
            this.fields.delete(key.toLowerCase());
        }
        append(key: string, value: string) {
            this.set(key, this.has(key) ? this.get(key) + ', ' + value : value);
        }
        forEach(callback: (value: string, key: string) => void) {
            this.fields.forEach(callback);
        }
        entries() {
            return this.fields.entries();
        }
        keys() {
            return this.fields.keys();
        }
        values() {
            return this.fields.values();
        }
        [Symbol.iterator]() {
            return this.entries();
        }
    }
    class Request {
        url: string;
        method: string;
        headers: Headers;
        body: string | null;
        credentials = 'same-origin';
        mode = 'cors';
        constructor(input: string | Request, options: { method?: string; headers?: Record<string, string> | Headers; body?: string } = {}) {
            this.url = typeof input === 'string' ? input : input.url;
            this.method = options.method ?? (typeof input === 'string' ? 'GET' : input.method);
            this.headers = new Headers(options.headers ?? (typeof input === 'string' ? {} : input.headers));
            this.body = options.body ?? (typeof input === 'string' ? null : input.body);
        }
        clone() {
            return new Request(this);
        }
    }
    class Response {
        status: number;
        headers: Headers;
        constructor(private content = '', options: { status?: number; headers?: Record<string, string> } = {}) {
            this.status = options.status ?? 200;
            this.headers = new Headers(options.headers);
        }
        get ok() {
            return this.status >= 200 && this.status < 300;
        }
        async text() {
            return this.content;
        }
        async json() {
            return JSON.parse(this.content);
        }
        clone() {
            return new Response(this.content, { status: this.status });
        }
    }
    class Element extends EventTarget {
        tagName: string;
        nodeName: string;
        nodeType = 1;
        style: Record<string, string> = {};
        children: Element[] = [];
        attributes = new Map<string, string>();
        parentNode: Element | null = null;
        width = 300;
        height = 150;
        textContent = '';
        innerHTML = '';
        constructor(tag: string) {
            super();
            this.tagName = String(tag).toUpperCase();
            this.nodeName = this.tagName;
            this.nodeType = 1;
            this.style = {};
            this.children = [];
            this.attributes = new Map();
            this.width = 300;
            this.height = 150;
            this.textContent = '';
            this.innerHTML = '';
        }
        appendChild(node: Element) {
            node.parentNode = this;
            this.children.push(node);
            return node;
        }
        removeChild(node: Element) {
            this.children = this.children.filter((value) => value !== node);
            node.parentNode = null;
            return node;
        }
        setAttribute(name: string, value: string) {
            this.attributes.set(name, String(value));
            Reflect.set(this, name, String(value));
        }
        getAttribute(name: string) {
            return this.attributes.get(name) ?? null;
        }
        getElementsByTagName(tag: string) {
            return this.children.filter((child) => child.tagName === tag.toUpperCase());
        }
        querySelector() {
            return null;
        }
        querySelectorAll() {
            return [];
        }
        getBoundingClientRect() {
            return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
        }
        getContext() {
            return null;
        }
        toDataURL() {
            return 'data:,';
        }
        remove() {
            this.parentNode?.removeChild(this);
        }
    }
    class Anchor extends Element {
        private url: URL;
        constructor() {
            super('a');
            this.url = new URL('https://www.tiktok.com/');
        }
        set href(value: string) {
            this.url = new URL(String(value), 'https://www.tiktok.com/');
        }
        get href() {
            return this.url.href;
        }
        get protocol() {
            return this.url.protocol;
        }
        get host() {
            return this.url.host;
        }
        get hostname() {
            return this.url.hostname;
        }
        get port() {
            return this.url.port;
        }
        get pathname() {
            return this.url.pathname;
        }
        get search() {
            return this.url.search;
        }
        get hash() {
            return this.url.hash;
        }
        get origin() {
            return this.url.origin;
        }
    }
    class Document extends EventTarget {
        documentElement: Element;
        head: Element;
        body: Element;
        readyState: string;
        visibilityState: string;
        hidden: boolean;
        referrer: string;
        domain: string;
        characterSet: string;
        currentScript: Element | null;
        private cookies: Map<string, string>;
        constructor() {
            super();
            this.documentElement = new Element('html');
            this.head = new Element('head');
            this.body = new Element('body');
            this.documentElement.appendChild(this.head);
            this.documentElement.appendChild(this.body);
            this.readyState = 'complete';
            this.visibilityState = 'visible';
            this.hidden = false;
            this.referrer = '';
            this.domain = 'www.tiktok.com';
            this.characterSet = 'UTF-8';
            this.currentScript = null;
            this.cookies = new Map(
                settings.cookie.split(';').map((part) => {
                    const at = part.indexOf('=');
                    return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
                })
            );
        }
        get cookie() {
            return [...this.cookies].map(([key, value]) => key + '=' + value).join('; ');
        }
        set cookie(value: string) {
            const entry = String(value).split(';')[0];
            const at = entry.indexOf('=');
            if (at > 0) this.cookies.set(entry.slice(0, at).trim(), entry.slice(at + 1));
        }
        createElement(tag: string) {
            return String(tag).toLowerCase() === 'a' ? new Anchor() : new Element(tag);
        }
        createElementNS(namespace: string | null, tag: string) {
            return this.createElement(tag);
        }
        createTextNode(value: string) {
            return { nodeType: 3, textContent: String(value) };
        }
        getElementById() {
            return null;
        }
        getElementsByTagName(tag: string) {
            return tag === 'head' ? [this.head] : tag === 'body' ? [this.body] : tag === 'script' ? [] : [];
        }
        querySelector() {
            return null;
        }
        querySelectorAll() {
            return [];
        }
        hasFocus() {
            return true;
        }
    }
    class XMLHttpRequest extends EventTarget {
        method = '';
        url = '';
        readyState = 0;
        status = 0;
        responseText = '';
        open(method: string, url: string) {
            this.method = method;
            this.url = url;
            this.readyState = 1;
        }
        setRequestHeader() {}
        getAllResponseHeaders() {
            return '';
        }
        getResponseHeader() {
            return null;
        }
        send() {
            this.readyState = 4;
            this.status = 204;
            this.responseText = '';
        }
        abort() {}
    }
    const location = new URL('https://www.tiktok.com/live');
    const document = new Document();
    const navigator = {
        userAgent: settings.userAgent,
        appVersion: settings.userAgent.slice(8),
        appCodeName: 'Mozilla',
        appName: 'Netscape',
        platform: 'Linux x86_64',
        language: 'en-US',
        languages: ['en-US', 'en'],
        cookieEnabled: true,
        onLine: true,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        maxTouchPoints: 0,
        webdriver: false,
        vendor: 'Google Inc.',
        plugins: Object.assign([], { item: () => null, namedItem: () => null, refresh: noop }),
        mimeTypes: Object.assign([], { item: () => null, namedItem: () => null }),
        connection: { effectiveType: '4g', downlink: 10, rtt: 50, saveData: false },
        permissions: { query: async () => ({ state: 'prompt' }) },
        sendBeacon: () => true,
    };
    const start = Date.now();
    let nextTimer = 1;
    const eventTarget = new EventTarget();
    Object.assign(globalThis, {
        window: globalThis,
        self: globalThis,
        top: globalThis,
        parent: globalThis,
        frames: globalThis,
        document,
        location,
        navigator,
        origin: location.origin,
        name: '',
        localStorage: new Storage(),
        sessionStorage: new Storage(),
        screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040, colorDepth: 24, pixelDepth: 24 },
        innerWidth: 1920,
        innerHeight: 1080,
        outerWidth: 1920,
        outerHeight: 1080,
        devicePixelRatio: 1,
        screenX: 0,
        screenY: 0,
        pageXOffset: 0,
        pageYOffset: 0,
        EventTarget,
        Element,
        HTMLElement: Element,
        HTMLCanvasElement: Element,
        HTMLAnchorElement: Anchor,
        Document,
        XMLHttpRequest,
        Headers,
        Request,
        Response,
        Image: class Image extends Element {
            constructor() {
                super('img');
            }
        },
        addEventListener: eventTarget.addEventListener.bind(eventTarget),
        removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
        dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
        setTimeout: () => nextTimer++,
        setInterval: () => nextTimer++,
        clearTimeout: noop,
        clearInterval: noop,
        requestAnimationFrame: () => nextTimer++,
        cancelAnimationFrame: noop,
        queueMicrotask: (callback: () => void) => Promise.resolve().then(callback),
        fetch: async () => new Response('', { status: 204 }),
        performance: {
            now: () => Date.now() - start,
            timeOrigin: start,
            timing: { navigationStart: start },
            getEntriesByType: () => [],
            getEntriesByName: () => [],
            mark: noop,
            measure: noop,
        },
        crypto: {
            getRandomValues: <T extends ArrayBufferView>(array: T) => {
                const bytes = (globalThis as any).__localRandom(array.byteLength);
                new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(bytes);
                return array;
            },
        },
        chrome: { runtime: {}, loadTimes: () => ({}), csi: () => ({}) },
        matchMedia: (media: string) => ({ media, matches: false, addListener: noop, removeListener: noop, addEventListener: noop, removeEventListener: noop }),
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        MutationObserver: class {
            observe() {}
            disconnect() {}
            takeRecords() {
                return [];
            }
        },
        console: { log: noop, warn: noop, error: noop, info: noop, debug: noop },
    });
    Object.assign(document, { defaultView: globalThis, location, URL: location.href, documentURI: location.href });
}

// Node evaluates this small ESM host in a disposable process. The browser function and
// downloaded SDK are delivered over stdin, so the existing bundler needs no extra entries.
const SIGNING_CHILD_SOURCE = String.raw`
import vm from 'node:vm';
import { createHash, randomBytes } from 'node:crypto';
const pieces = [];
let received = 0;
for await (const piece of process.stdin) {
    received += piece.length;
    if (received > 9 * 1024 * 1024) process.exit(2);
    pieces.push(piece);
}
try {
    const input = JSON.parse(Buffer.concat(pieces).toString('utf8'));
    if (typeof WebAssembly !== 'undefined') throw Error('Unsupported runtime');
    if (typeof input.sdk !== 'string' || createHash('sha256').update(input.sdk).digest('hex') !== 'dee22566273d398e074df6db40f39cfd827f6b8efd6fc382de03c44c501299ac') throw Error('SDK integrity failure');
    if (typeof input.browser !== 'string' || input.browser.length > 65536) throw Error('Invalid browser setup');
    for (const [value, limit] of [[input.cookie, 16384], [input.userAgent, 2048], [input.url, 262144]]) {
        if (typeof value !== 'string' || Buffer.byteLength(value) > limit || /[\r\n]/.test(value)) throw Error('Invalid input');
    }
    const sandbox = vm.createContext({
        URL, URLSearchParams, TextEncoder, TextDecoder,
        __localRandom: count => {
            if (!Number.isInteger(count) || count < 0 || count > 65536) throw Error('Invalid entropy size');
            return [...randomBytes(count)];
        },
    }, { codeGeneration: { strings: true, wasm: false }, microtaskMode: 'afterEvaluate' });
    const evaluate = source => new vm.Script(source).runInContext(sandbox, { timeout: 10000 });
    const settings = JSON.stringify({ cookie: input.cookie, userAgent: input.userAgent });
    evaluate('(' + input.browser + ')(' + settings + ')');
    evaluate(input.sdk);
    evaluate('byted_acrawler.init({ aid: 1988, enablePathList: ["/webcast/"] }); globalThis.__signSocket = byted_acrawler.registerWsSigner();');
    const separator = input.url.indexOf('?');
    if (separator < 0) throw Error('Missing socket query');
    sandbox.__socketQuery = input.url.slice(separator + 1);
    const signature = evaluate('__signSocket({ "X-MS-Q": __socketQuery, "X-MS-STUB": "" })');
    if (typeof signature?.['X-Gnarly'] !== 'string' || !signature['X-Gnarly']) throw Error('No socket signature');
    process.stdout.write(JSON.stringify({ signed: input.url + '&X-Gnarly=' + encodeURIComponent(signature['X-Gnarly']) }));
} catch {
    process.stdout.write(JSON.stringify({ error: 'Local signing failed.' }));
    process.exitCode = 1;
}
`;

export interface NodeProcessOptions {
    bundleSource: string;
    cookie: string;
    userAgent: string;
}

/** The VM is not a security boundary; process limits bound execution and cleanup. */
export function createNodeProcessSigner(
    settings: NodeProcessOptions,
    signal?: AbortSignal,
    deadlineMs = 15000
): {
    sign(url: string, product: string): Promise<string>;
    close(): Promise<void>;
} {
    if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 15000) throw new RangeError('Invalid Node signing deadline.');
    const lifetime = new AbortController();
    const abort = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
    let completion: Promise<string> | undefined;
    let disposed = false;
    return {
        sign(url, product) {
            if (disposed) return Promise.reject(new Error('Node signer is closed.'));
            if (completion) return Promise.reject(new Error('Node signer already used.'));
            if (product !== 'ws' || Buffer.byteLength(url) > 262144 || Buffer.byteLength(settings.bundleSource) > SDK_LIMIT)
                return Promise.reject(new Error('Invalid Node signing request.'));
            if (abort.aborted) return Promise.reject(abort.reason);
            completion = new Promise((resolve, reject) => {
                const child = spawn(
                    process.execPath,
                    ['--max-old-space-size=192', '--max-semi-space-size=8', '--no-expose-wasm', '--input-type=module', '--eval', SIGNING_CHILD_SOURCE],
                    {
                        windowsHide: true,
                        stdio: ['pipe', 'pipe', 'ignore'],
                        env: Object.fromEntries(['SystemRoot', 'WINDIR', 'TEMP', 'TMP'].filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]!])),
                    }
                );
                let output = '';
                let failure: Error | undefined;
                const terminate = (error: Error) => {
                    if (failure) return;
                    failure = error;
                    child.kill();
                };
                const canceled = () => terminate(new Error('Node signing canceled.'));
                const timeout = setTimeout(() => terminate(new Error('Node signing timed out.')), deadlineMs);
                abort.addEventListener('abort', canceled, { once: true });
                child.once('error', () => terminate(new Error('Node signer process failed.')));
                child.stdin.once('error', () => terminate(new Error('Node signer input failed.')));
                child.stdout.setEncoding('utf8');
                child.stdout.on('data', (text: string) => {
                    if (failure) return;
                    if (Buffer.byteLength(output) + Buffer.byteLength(text) > 512 * 1024) return terminate(new Error('Node signer output exceeded limit.'));
                    output += text;
                });
                child.once('close', (code) => {
                    clearTimeout(timeout);
                    abort.removeEventListener('abort', canceled);
                    if (failure) return reject(failure);
                    if (code !== 0) return reject(new Error('Node LIVE signing failed.'));
                    try {
                        const answer = JSON.parse(output);
                        if (typeof answer.signed !== 'string' || answer.error) throw new Error('No signature.');
                        resolve(answer.signed);
                    } catch {
                        reject(new Error('Invalid Node signer response.'));
                    }
                });
                if (abort.aborted) canceled();
                else
                    child.stdin.end(
                        JSON.stringify({ sdk: settings.bundleSource, browser: installLocalBrowser.toString(), cookie: settings.cookie, userAgent: settings.userAgent, url })
                    );
            });
            return completion;
        },
        async close() {
            disposed = true;
            lifetime.abort();
            await completion?.catch(() => undefined);
        },
    };
}

export function localHttpError(statusCode: number, retryAfter: string | null): Error {
    return Object.assign(new Error(`Local signing request failed (HTTP ${statusCode}).`), { statusCode, retryAfter });
}

export function isRateLimited(error: unknown, seen = new Set<unknown>()): boolean {
    if (!error || typeof error !== 'object' || seen.has(error)) return false;
    seen.add(error);
    const value = error as any;
    if (value.statusCode === 429 || value.status === 429 || value.retryAfter != null || value.headers?.['retry-after'] != null) return true;
    return [value.response, value.cause, value.config?.requestErr, ...(Array.isArray(value.config?.requestErrs) ? value.config.requestErrs : [])].some((cause) =>
        isRateLimited(cause, seen)
    );
}

async function readLimitedResponse(response: Response, maximum: number): Promise<string> {
    if (Number(response.headers.get('content-length')) > maximum) {
        await response.body?.cancel();
        throw new Error('Local signing response exceeds size limit.');
    }
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return Buffer.concat(chunks, length).toString('utf8');
            length += value.byteLength;
            if (length > maximum) throw new Error('Local signing response exceeds size limit.');
            chunks.push(Buffer.from(value));
        }
    } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
    } finally {
        reader.releaseLock();
    }
}

/** A transient anonymous cookie, never a stored TikTok login. */
export async function guestCookie(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
    const response = await fetcher('https://www.tiktok.com/live', {
        redirect: 'error',
        headers: { 'user-agent': USER_AGENT, 'accept-language': 'en-US,en;q=0.9' },
        signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw localHttpError(response.status, response.headers.get('retry-after'));
    }
    const cookies = response.headers.getSetCookie().map((header) => header.slice(0, header.indexOf(';') < 0 ? undefined : header.indexOf(';')));
    await readLimitedResponse(response, 4 * 1024 * 1024);
    const cookie = cookies.join('; ');
    if (!cookies.some((entry) => /^ttwid=.+/.test(entry))) throw new Error('TikTok did not issue a guest identity.');
    if (Buffer.byteLength(cookie) > 16384 || /[\r\n]/.test(cookie)) throw new Error('Invalid TikTok guest identity.');
    return cookie;
}

async function readVerifiedSdk(cachePath: string, signal?: AbortSignal): Promise<string> {
    const valid = (text: string) => createHash('sha256').update(text).digest('hex') === SDK_DIGEST;
    try {
        const info = await fs.lstat(cachePath);
        if (info.isSymbolicLink() || !info.isFile()) throw new Error('Signing cache must be a regular file.');
        if (info.size <= SDK_LIMIT) {
            const cached = await fs.readFile(cachePath, { encoding: 'utf8', signal });
            if (valid(cached)) return cached;
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const response = await fetch(SDK_URL, {
        redirect: 'error',
        signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw localHttpError(response.status, response.headers.get('retry-after'));
    }
    const source = await readLimitedResponse(response, SDK_LIMIT);
    if (!valid(source)) throw new Error('TikTok signing SDK failed SHA-256 verification.');
    signal?.throwIfAborted();
    const pending = cachePath + '.' + randomUUID() + '.tmp';
    try {
        await fs.writeFile(pending, source, { flag: 'wx', mode: 0o600, signal });
        await fs.rename(pending, cachePath);
    } finally {
        await fs.rm(pending, { force: true }).catch(() => undefined);
    }
    return source;
}

/** Encode once, before signing; the signed query is sent verbatim to the socket. */
function unsignedSocketUrl(roomId: string, cookie: string): string {
    const cookies = new Map(
        cookie.split(';').map((entry) => {
            const at = entry.indexOf('=');
            return [entry.slice(0, at).trim(), entry.slice(at + 1).trim()];
        })
    );
    const device = cookies.get('tt_webid_v2') || cookies.get('tt_webid') || String(1000000000000000000n + (randomBytes(8).readBigUInt64BE() % 7000000000000000000n));
    const query = new URLSearchParams({
        aid: '1988',
        app_name: 'tiktok_web',
        live_id: '12',
        version_code: '270000',
        update_version_code: '2.0.0',
        room_id: roomId,
        device_id: device,
        did_rule: '0',
        device_platform: 'web',
        identity: 'audience',
        ws_direct: '1',
        sup_ws_ds_opt: '1',
        client_enter: '1',
        compress: 'gzip',
        resp_content_type: 'protobuf',
        app_language: 'en',
        webcast_language: 'en',
        browser_language: 'en-US',
        browser_platform: 'Linux x86_64',
        browser_name: 'Mozilla',
        browser_version: USER_AGENT.slice('Mozilla/'.length),
        browser_online: 'true',
        cookie_enabled: 'true',
        screen_width: '1920',
        screen_height: '1080',
        tz_name: Intl.DateTimeFormat().resolvedOptions().timeZone,
        heartbeat_duration: '10000',
        last_rtt: '-1',
    });
    return SOCKET_ENDPOINT + '?' + query.toString();
}

export interface LocalConnection {
    baseUrl: string;
    query: string;
    cookie: string;
    userAgent: string;
}
export interface PreparationOptions {
    cacheDirectory: string;
    cookie?: string;
    signal?: AbortSignal;
}
export interface LocalSigner {
    sign(url: string, product: 'ws'): string | Promise<string>;
    close(): void | Promise<void>;
}
export interface PreparationFixtures {
    fetcher?: typeof fetch;
    loadBundle?: (options: { cachePath: string; timeoutMs: number }) => Promise<string>;
    createSigner?: (options: NodeProcessOptions) => Promise<LocalSigner>;
}
let preparations = 0;

export async function prepareLocalConnection(roomId: string, options: PreparationOptions, fixtures: PreparationFixtures = {}): Promise<LocalConnection> {
    const { signal, cacheDirectory } = options;
    signal?.throwIfAborted();
    if (!/^\d{1,30}$/.test(roomId)) throw new TypeError('Invalid LIVE room ID.');
    if (!path.isAbsolute(cacheDirectory)) throw new TypeError('Signing cache must be an absolute directory.');
    if (options.cookie && (Buffer.byteLength(options.cookie) > 16384 || /[\r\n]/.test(options.cookie))) throw new TypeError('Invalid local signing session.');
    if (preparations >= 2) throw new Error('Local LIVE signer is busy; retry later.');
    preparations++;
    let signer: LocalSigner | undefined;
    try {
        const cookie = options.cookie || (await guestCookie(signal, fixtures.fetcher));
        signal?.throwIfAborted();
        await fs.mkdir(cacheDirectory, { recursive: true, mode: 0o700 });
        if ((await fs.lstat(cacheDirectory)).isSymbolicLink()) throw new TypeError('Signing cache must not be a symbolic link.');
        const cachePath = path.join(cacheDirectory, 'webmssdk-1.0.0.388.js');
        const bundleSource = fixtures.loadBundle ? await fixtures.loadBundle({ cachePath, timeoutMs: 15000 }) : await readVerifiedSdk(cachePath, signal);
        signal?.throwIfAborted();
        const settings = { bundleSource, cookie, userAgent: USER_AGENT };
        signer = fixtures.createSigner ? await fixtures.createSigner(settings) : createNodeProcessSigner(settings, signal);
        const unsigned = unsignedSocketUrl(roomId, cookie);
        const signed = await signer.sign(unsigned, 'ws');
        signal?.throwIfAborted();
        if (!signed.startsWith(unsigned + '&X-Gnarly=') || !new URL(signed).searchParams.get('X-Gnarly')) throw new Error('Invalid locally signed LIVE connection.');
        return { baseUrl: SOCKET_ENDPOINT, query: signed.slice(SOCKET_ENDPOINT.length + 1), cookie, userAgent: USER_AGENT };
    } finally {
        try {
            await signer?.close();
        } finally {
            preparations--;
        }
    }
}

export const prepareNodeLocalConnection = prepareLocalConnection;

async function directLiveLookup<T>(webClient: WebcastHttpClient, uniqueId: string, statusOnly: boolean, read: (info: any) => T): Promise<T> {
    const policy = statusOnly ? IsLiveRouteConfig : RoomIdRouteConfig;
    const failures: Error[] = [];
    const sources: Array<() => Promise<any>> = [];
    if (!policy.skipFetchRoomInfoFromHtmlRoute) sources.push(() => RouteConfig.fetchRoomInfoFromHtml({ webClient, uniqueId }));
    if (!policy.skipFetchRoomInfoFromApiLiveRoute) sources.push(async () => (await RouteConfig.fetchRoomInfoFromApiLive({ webClient, uniqueId })).data);
    for (const fetchInfo of sources) {
        try {
            return read(await fetchInfo());
        } catch (error) {
            if (error instanceof UserOfflineError || isRateLimited(error)) throw error;
            failures.push(error instanceof Error ? error : new Error(String(error)));
        }
    }
    throw new InvalidResponseCompositeError(
        { routeId: statusOnly ? 'fetchIsLiveRoute' : 'fetchRoomIdRoute', requestErrs: failures },
        'Failed to retrieve LIVE information directly from TikTok.'
    );
}

export function fetchLocalRoomId(webClient: WebcastHttpClient, uniqueId: string): Promise<string> {
    return directLiveLookup(webClient, uniqueId, false, (info) => {
        if (info?.liveRoom?.status === 4) throw new UserOfflineError('The requested user is offline.');
        if (!info?.user?.roomId) throw new InvalidResponseError({ routeId: 'fetchRoomIdRoute' }, 'Missing room ID.');
        return info.user.roomId;
    });
}

export function fetchLocalIsLive(webClient: WebcastHttpClient, uniqueId: string): Promise<boolean> {
    return directLiveLookup(webClient, uniqueId, true, (info) => {
        if (info?.liveRoom?.status === undefined) throw new InvalidResponseError({ routeId: 'fetchIsLiveRoute' }, 'Missing live status.');
        return info.liveRoom.status !== 4;
    });
}
