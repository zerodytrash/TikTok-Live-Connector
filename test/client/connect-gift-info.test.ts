import { describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';
import { ControlEvent } from '@/types/events';

const ROOM_ID = '7300000000000000001';
const gifts = [{ id: 5655, name: 'Rose', diamond_count: 1 }];

/** A connection whose signing and socket steps are stubbed, so connect() only exercises the pre-socket fetches. */
function createConnection() {
    const connection = new TikTokLiveConnection('creator', {
        enableExtendedGiftInfo: true,
        fetchRoomInfoOnConnect: false,
        processInitialData: false
    });

    const fetchSignedWebSocket = vi.spyOn(RouteConfig, 'fetchSignedWebSocketFromProvider').mockResolvedValue({
        fetchResult: { cursor: 'cursor', internalExt: 'ext', pushServer: 'wss://example.invalid', routeParams: {} },
        fetchResultCookieHeader: undefined,
        fetchResultRoomId: undefined
    } as any);
    const setupWebsocket = vi.spyOn(connection as any, 'setupWebsocket').mockResolvedValue(undefined);

    return { connection, fetchSignedWebSocket, setupWebsocket };
}

describe('connect() with enableExtendedGiftInfo', () => {
    it('caches the gift list when the fetch succeeds', async () => {
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const { connection } = createConnection();

        const state = await connection.connect(ROOM_ID);
        expect(state.isConnected).toBe(true);
        expect(state.availableGifts).toEqual(gifts);
    });

    it('still connects when the gift list cannot be fetched', async () => {
        const failure = new Error('This endpoint requires a Business plan');
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockRejectedValue(failure);
        const { connection, fetchSignedWebSocket, setupWebsocket } = createConnection();
        const onError = vi.fn();
        connection.on(ControlEvent.ERROR, onError);

        const state = await connection.connect(ROOM_ID);
        expect(state.isConnected).toBe(true);
        expect(state.availableGifts).toBeNull();
        expect(fetchSignedWebSocket).toHaveBeenCalledOnce();
        expect(setupWebsocket).toHaveBeenCalledOnce();
        expect(onError).toHaveBeenCalledOnce();
        expect(onError).toHaveBeenCalledWith({ info: 'Failed to fetch room gifts.', exception: failure });
    });

    it('still connects on a gift list failure when nothing listens for errors', async () => {
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockRejectedValue(new Error('HTTP 403'));
        const { connection } = createConnection();

        await expect(connection.connect(ROOM_ID)).resolves.toMatchObject({ isConnected: true, availableGifts: null });
    });

    it('does not fetch the gift list when the option is off', async () => {
        const fetchRoomGifts = vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const { connection } = createConnection();
        connection.options.enableExtendedGiftInfo = false;

        await connection.connect(ROOM_ID);
        expect(fetchRoomGifts).not.toHaveBeenCalled();
        expect(connection.availableGifts).toBeNull();
    });
});
