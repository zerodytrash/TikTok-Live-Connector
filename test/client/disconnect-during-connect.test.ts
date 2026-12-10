import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';
import { AlreadyConnectingError, ConnectCancelledError } from '@/types/errors';
import { ControlEvent, WebcastEvent } from '@/types/events';

const ROOM_ID = '7300000000000000001';
const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

function signedResult(pushServer = 'wss://example.invalid', messages: unknown[] = []) {
    return {
        fetchResult: { cursor: 'cursor', internalExt: 'ext', pushServer, routeParams: {}, messages },
        fetchResultCookieHeader: undefined,
        fetchResultRoomId: undefined
    } as any;
}

function createConnection(processInitialData = false) {
    return new TikTokLiveConnection('creator', { fetchRoomInfoOnConnect: false, processInitialData });
}

describe('disconnect() during connect()', () => {
    let server: Server | undefined;
    const sockets: Socket[] = [];

    afterEach(async () => {
        // Upgraded sockets are detached from the HTTP server, so destroy them directly
        sockets.splice(0).forEach((socket) => socket.destroy());
        server?.closeAllConnections();
        await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
        server = undefined;
    });

    it('cancels the attempt before a socket is opened', async () => {
        let release!: (value: unknown) => void;
        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockImplementation(() => new Promise((resolve) => { release = resolve; }) as any);
        const connection = createConnection();
        const setupWebsocket = vi.spyOn(connection as any, 'setupWebsocket').mockResolvedValue(undefined);
        const onError = vi.fn();
        const onConnected = vi.fn();
        connection.on(ControlEvent.ERROR, onError);
        connection.on(ControlEvent.CONNECTED, onConnected);

        const connecting = connection.connect(ROOM_ID);
        const outcome = connecting.then(() => 'connected', (err) => err);
        await tick();

        const disconnecting = connection.disconnect();
        expect(connection.isConnecting).toBe(true);
        await expect(connection.connect(ROOM_ID)).rejects.toBeInstanceOf(AlreadyConnectingError);

        release(signedResult());
        await disconnecting;

        expect(await outcome).toBeInstanceOf(ConnectCancelledError);
        expect(setupWebsocket).not.toHaveBeenCalled();
        expect(connection.isConnecting).toBe(false);
        expect(connection.isConnected).toBe(false);
        expect(onConnected).not.toHaveBeenCalled();
        expect(onError).not.toHaveBeenCalled();
    });

    it('allows a new connect() once disconnect() has resolved', async () => {
        const releases: Array<(value: unknown) => void> = [];
        const sign = vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockImplementation(() => new Promise((resolve) => { releases.push(resolve); }) as any);
        const connection = createConnection();
        const setupWebsocket = vi.spyOn(connection as any, 'setupWebsocket').mockResolvedValue(undefined);

        const first = connection.connect(ROOM_ID).catch((err) => err);
        await tick();
        const disconnecting = connection.disconnect();
        releases[0](signedResult());
        await disconnecting;
        expect(await first).toBeInstanceOf(ConnectCancelledError);

        const second = connection.connect(ROOM_ID);
        await tick();
        releases[1](signedResult());
        await expect(second).resolves.toMatchObject({ isConnected: true });
        expect(sign).toHaveBeenCalledTimes(2);
        expect(setupWebsocket).toHaveBeenCalledTimes(1);
    });

    it('aborts a WebSocket handshake that is still in flight', async () => {
        server = createServer();
        server.on('connection', (socket) => sockets.push(socket));
        // Never answer the handshake; keep reading so the server sees the client hang up
        let clientHungUp = false;
        server.on('upgrade', (_req, socket) => {
            socket.on('end', () => { clientHungUp = true; });
            socket.resume();
        });
        await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;

        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue(signedResult(`ws://127.0.0.1:${port}/`));
        const connection = createConnection();

        const outcome = connection.connect(ROOM_ID).then(() => 'connected', (err) => err);
        await tick(100);
        expect(sockets).toHaveLength(1);
        expect(connection.wsClient).not.toBeNull();

        await connection.disconnect();
        expect(await outcome).toBeInstanceOf(ConnectCancelledError);
        expect(connection.wsClient).toBeNull();
        expect(connection.isConnected).toBe(false);

        await tick(100);
        expect(clientHungUp).toBe(true);
    });

    it('does not cancel or stall connect() when the initial batch carries a stream-end control message', async () => {
        const controlMessage = {
            method: 'WebcastControlMessage',
            payload: new Uint8Array(),
            decodedData: { type: 'WebcastControlMessage', data: { action: 3 } }
        };
        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue(signedResult(undefined, [controlMessage]));
        const connection = createConnection(true);
        vi.spyOn(connection as any, 'setupWebsocket').mockResolvedValue(undefined);
        const onStreamEnd = vi.fn();
        connection.on(WebcastEvent.STREAM_END, onStreamEnd);

        await expect(connection.connect(ROOM_ID)).resolves.toMatchObject({ isConnected: true });
        expect(onStreamEnd).toHaveBeenCalledWith({ action: 3 });
    });

    it('still resets the state when disconnect() is called with no connection', async () => {
        const connection = createConnection();
        await expect(connection.disconnect()).resolves.toBeUndefined();
        expect(connection.isConnected).toBe(false);
    });
});
