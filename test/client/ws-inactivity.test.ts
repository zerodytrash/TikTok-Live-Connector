import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';
import { ControlEvent } from '@/types/events';

const ROOM_ID = '7300000000000000001';
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('WebSocket inactivity timeout', () => {
    let wss: WebSocketServer | undefined;

    afterEach(async () => {
        wss?.clients.forEach((client) => client.terminate());
        await new Promise<void>((resolve) => (wss ? wss.close(() => resolve()) : resolve()));
        wss = undefined;
    });

    /** Connect through a local WebSocket server that either stays silent or answers every frame it receives. */
    async function connect(serverAnswers: boolean, inactivityTimeout: number) {
        wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        await new Promise<void>((resolve) => wss!.once('listening', () => resolve()));
        wss.on('connection', (socket) => {
            if (serverAnswers) socket.on('message', () => socket.send(Buffer.from([0x00])));
        });
        const { port } = wss.address() as AddressInfo;

        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue({
            fetchResult: { cursor: 'cursor', internalExt: 'ext', pushServer: `ws://127.0.0.1:${port}/`, routeParams: {}, messages: [] },
            fetchResultCookieHeader: undefined,
            fetchResultRoomId: undefined
        } as any);

        const connection = new TikTokLiveConnection('creator', {
            fetchRoomInfoOnConnect: false,
            processInitialData: false,
            wsConfigOverrides: { DEFAULT_WS_PING_INTERVAL: 20, DEFAULT_WS_INACTIVITY_TIMEOUT: inactivityTimeout }
        });

        const errors: string[] = [];
        const onDisconnected = vi.fn();
        connection.on(ControlEvent.ERROR, ({ exception }) => { errors.push(exception.message); });
        connection.on(ControlEvent.DISCONNECTED, onDisconnected);

        await connection.connect(ROOM_ID);
        return { connection, errors, onDisconnected };
    }

    it('disconnects when the server goes silent', async () => {
        const { connection, errors, onDisconnected } = await connect(false, 80);
        expect(connection.isConnected).toBe(true);

        await vi.waitFor(() => expect(onDisconnected).toHaveBeenCalledOnce(), { timeout: 2000 });
        expect(onDisconnected).toHaveBeenCalledWith({ code: 1006, reason: '' });
        expect(connection.isConnected).toBe(false);
        expect(connection.wsClient).toBeNull();
        expect(errors.some((message) => /^No data received from the WebSocket for \d+ ms\. Closing the connection\.$/.test(message))).toBe(true);
    });

    it('stays connected while the server keeps answering heartbeats', async () => {
        const { connection, errors, onDisconnected } = await connect(true, 80);

        await tick(400);
        expect(connection.isConnected).toBe(true);
        expect(onDisconnected).not.toHaveBeenCalled();
        expect(errors.filter((message) => message.startsWith('No data received'))).toEqual([]);
        await connection.disconnect();
    });

    it('does not disconnect a silent socket when the timeout is 0', async () => {
        const { connection, onDisconnected } = await connect(false, 0);

        await tick(400);
        expect(connection.isConnected).toBe(true);
        expect(onDisconnected).not.toHaveBeenCalled();
        await connection.disconnect();
    });

    it('can connect again after an inactivity disconnect', async () => {
        const { connection, onDisconnected } = await connect(false, 80);
        await vi.waitFor(() => expect(onDisconnected).toHaveBeenCalledOnce(), { timeout: 2000 });

        await expect(connection.connect(ROOM_ID)).resolves.toMatchObject({ isConnected: true });
        await connection.disconnect();
    });
});
