import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { WebcastChatMessage } from 'tiktok-live-proto/v3';
import { TikTokLiveConnection } from '@/lib/client';
import { WebcastPushConnection } from '@/lib/client/legacy';
import { RouteConfig } from '@/lib/web/config';
import { ControlEvent, WebcastEvent } from '@/types/events';

// A chat message with every field at its decoded default, as the legacy converter expects the full shape
const chat = (comment: string) => ({
    method: 'WebcastChatMessage',
    payload: new Uint8Array(),
    decodedData: { type: 'WebcastChatMessage', data: { ...WebcastChatMessage.decode(new Uint8Array()), comment } }
});

class ReplayClient extends TikTokLiveConnection {
    replay(messages: unknown[]) {
        return this.processProtoMessageFetchResult({ messages } as any);
    }
}

describe('errors thrown by event listeners', () => {
    let wss: WebSocketServer | undefined;

    afterEach(async () => {
        wss?.clients.forEach((client) => client.terminate());
        await new Promise<void>((resolve) => (wss ? wss.close(() => resolve()) : resolve()));
        wss = undefined;
    });

    it('reports a throwing decodedData listener and keeps processing the batch', async () => {
        const connection = new ReplayClient('creator');
        const failure = new Error('listener bug');
        const onError = vi.fn();
        const onChat = vi.fn();
        connection.on(ControlEvent.ERROR, onError);
        connection.on(WebcastEvent.CHAT, onChat);
        connection.once(ControlEvent.DECODED_DATA, () => { throw failure; });

        await expect(connection.replay([chat('first'), chat('second')])).resolves.toBeUndefined();
        expect(onError).toHaveBeenCalledOnce();
        expect(onError).toHaveBeenCalledWith({ info: 'Failed to process decoded data', exception: failure });
        expect(onChat).toHaveBeenCalledOnce();
        expect(onChat.mock.calls[0][0].comment).toBe('second');
    });

    it('does not reject when nothing listens for errors', async () => {
        const connection = new ReplayClient('creator');
        connection.on(ControlEvent.DECODED_DATA, () => { throw new Error('listener bug'); });

        await expect(connection.replay([chat('first')])).resolves.toBeUndefined();
    });

    it('reports throwing listeners in the legacy client and keeps processing the batch', async () => {
        const connection = new WebcastPushConnection('creator', {});
        const onError = vi.fn();
        const onChat = vi.fn();
        connection.on(ControlEvent.ERROR, onError);
        connection.once(ControlEvent.RAW_DATA, () => { throw new Error('raw bug'); });
        connection.once(WebcastEvent.CHAT, () => { throw new Error('chat bug'); });
        connection.on(WebcastEvent.CHAT, onChat);

        await expect((connection as any).processProtoMessageFetchResult({ messages: [chat('first'), chat('second')] })).resolves.toBeUndefined();
        expect(onError.mock.calls.map(([event]) => event.exception.message)).toEqual(['raw bug', 'chat bug']);
        // The throwing listener ran first for the first message, so only the second one reached onChat
        expect(onChat).toHaveBeenCalledOnce();
        expect(onChat.mock.calls[0][0].comment).toBe('second');
    });

    it('reports a throwing websocketData listener for a frame received on the socket', async () => {
        wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        await new Promise<void>((resolve) => wss!.once('listening', () => resolve()));
        wss.on('connection', (socket) => socket.send(Buffer.from([0x00])));
        const { port } = wss.address() as AddressInfo;

        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue({
            fetchResult: { cursor: 'cursor', internalExt: 'ext', pushServer: `ws://127.0.0.1:${port}/`, routeParams: {}, messages: [] },
            fetchResultCookieHeader: undefined,
            fetchResultRoomId: undefined
        } as any);

        const connection = new TikTokLiveConnection('creator', { fetchRoomInfoOnConnect: false, processInitialData: false });
        const failure = new Error('raw frame bug');
        const reported = new Promise<{ info: string, exception: Error }>((resolve) => {
            connection.on(ControlEvent.ERROR, (event) => {
                if (event.exception === failure) resolve(event);
            });
        });
        connection.on(ControlEvent.WEBSOCKET_DATA, () => { throw failure; });

        await connection.connect('7300000000000000001');
        await expect(reported).resolves.toMatchObject({ info: 'Failed to process WebSocket data' });
        await connection.disconnect();
    });
});
