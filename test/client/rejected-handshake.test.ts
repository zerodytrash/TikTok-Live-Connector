import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';

const ROOM_ID = '7300000000000000001';
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a WebSocket handshake the server answers with a plain HTTP response', () => {
    let server: Server | undefined;

    afterEach(async () => {
        server?.closeAllConnections();
        await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
        server = undefined;
    });

    async function connectAgainst(statusCode: number, headers: Record<string, string>) {
        const sockets: Socket[] = [];
        server = createServer((_req, res) => {
            res.writeHead(statusCode, headers);
            res.end('blocked');
        });
        // A long keep-alive, so the socket only closes if the client closes it
        server.keepAliveTimeout = 60_000;
        server.on('connection', (socket) => sockets.push(socket));
        await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;

        vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue({
            fetchResult: { cursor: 'cursor', internalExt: 'ext', pushServer: `ws://127.0.0.1:${port}/`, routeParams: {}, messages: [] },
            fetchResultCookieHeader: undefined,
            fetchResultRoomId: undefined
        } as any);

        const connection = new TikTokLiveConnection('creator', { fetchRoomInfoOnConnect: false, processInitialData: false });
        let wsClient: TikTokLiveConnection['wsClient'] = null;
        const setupWebsocket = (connection as any).setupWebsocket.bind(connection);
        vi.spyOn(connection as any, 'setupWebsocket').mockImplementation((...args: unknown[]) => {
            const pending = setupWebsocket(...args);
            // Capture the client while the handshake is pending; the cookie lookup before it takes a few microtasks
            void tick(0).then(() => { wsClient = connection.wsClient; });
            return pending;
        });

        const outcome = await connection.connect(ROOM_ID).then(() => 'connected', (err: Error) => err);
        return { connection, outcome, sockets, getWsClient: () => wsClient };
    }

    it('rejects with the handshake message and releases the socket and client', async () => {
        const { connection, outcome, sockets, getWsClient } = await connectAgainst(200, { 'handshake-msg': 'room is closed' });

        expect(outcome).toBeInstanceOf(Error);
        expect((outcome as Error).message).toBe('Error connecting to WebSocket with message: room is closed');
        expect(connection.wsClient).toBeNull();
        expect(connection.isConnected).toBe(false);
        expect(connection.isConnecting).toBe(false);

        await tick(200);
        expect(sockets).toHaveLength(1);
        expect(sockets[0].destroyed).toBe(true);

        const wsClient = getWsClient();
        expect(wsClient).not.toBeNull();
        expect(wsClient!.readyState).toBe(wsClient!.CLOSED);
        expect(wsClient!.eventNames()).toEqual([]);
    });

    it('reports N/A when the response has no handshake message', async () => {
        const { outcome } = await connectAgainst(403, {});
        expect((outcome as Error).message).toBe('Error connecting to WebSocket with message: N/A');
    });

    it('can connect again afterwards', async () => {
        const { connection } = await connectAgainst(200, { 'handshake-msg': 'nope' });
        vi.spyOn(connection as any, 'setupWebsocket').mockResolvedValue(undefined);
        await expect(connection.connect(ROOM_ID)).resolves.toMatchObject({ isConnected: true });
    });
});
