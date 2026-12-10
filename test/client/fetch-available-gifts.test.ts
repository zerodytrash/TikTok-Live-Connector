import { describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';
import { WebcastEvent } from '@/types/events';
import { WebcastPushConnection } from '@/lib/client/legacy';

class ReplayClient extends TikTokLiveConnection {
    replay(type: string, data: Record<string, unknown>) {
        return this.processDecodedData({ type, data } as any);
    }
}

const gifts = [{ id: 5655, name: 'Rose', diamond_count: 1 }];

describe('TikTokLiveConnection.fetchAvailableGifts', () => {
    it('fetches the gifts of the current room and caches them on availableGifts', async () => {
        const fetchRoomGifts = vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new TikTokLiveConnection('creator');
        connection.webClient.roomId = '7300000000000000001';

        await expect(connection.fetchAvailableGifts()).resolves.toEqual(gifts);
        expect(connection.availableGifts).toEqual(gifts);
        expect(fetchRoomGifts).toHaveBeenCalledWith({ roomId: '7300000000000000001', webClient: connection.webClient });
    });

    it('resolves the room id first when it is not known yet', async () => {
        const fetchRoomGifts = vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new TikTokLiveConnection('creator');
        const fetchRoomId = vi.spyOn(connection, 'fetchRoomId').mockImplementation(async () => {
            connection.webClient.roomId = '7300000000000000002';
            return '7300000000000000002';
        });

        await expect(connection.fetchAvailableGifts()).resolves.toEqual(gifts);
        expect(fetchRoomId).toHaveBeenCalledOnce();
        expect(fetchRoomGifts).toHaveBeenCalledWith({ roomId: '7300000000000000002', webClient: connection.webClient });
    });

    it('uses an explicit room id without resolving one', async () => {
        const fetchRoomGifts = vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new TikTokLiveConnection('creator');
        const fetchRoomId = vi.spyOn(connection, 'fetchRoomId');

        await connection.fetchAvailableGifts('7300000000000000003');
        expect(fetchRoomId).not.toHaveBeenCalled();
        expect(fetchRoomGifts).toHaveBeenCalledWith({ roomId: '7300000000000000003', webClient: connection.webClient });
    });

    it('replaces the cached list when an explicit room id is fetched', async () => {
        const otherGifts = [{ id: 7000, name: 'Other', diamond_count: 5 }];
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValueOnce(gifts).mockResolvedValueOnce(otherGifts);
        const connection = new TikTokLiveConnection('creator');
        connection.webClient.roomId = '7300000000000000001';

        await connection.fetchAvailableGifts();
        await connection.fetchAvailableGifts('7300000000000000004');
        expect(connection.availableGifts).toEqual(otherGifts);
        expect(connection.roomId).toBe('7300000000000000001');
    });

    it('keeps the cached list and rejects when a later fetch fails', async () => {
        const failure = new Error('gift list unavailable');
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValueOnce(gifts).mockRejectedValueOnce(failure);
        const connection = new TikTokLiveConnection('creator');
        connection.webClient.roomId = '7300000000000000001';

        await connection.fetchAvailableGifts();
        await expect(connection.fetchAvailableGifts()).rejects.toBe(failure);
        expect(connection.availableGifts).toEqual(gifts);
    });

    it('attaches extendedGiftInfo to gift events after a manual fetch, without enableExtendedGiftInfo', async () => {
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new ReplayClient('creator');
        connection.webClient.roomId = '7300000000000000001';
        const onGift = vi.fn();
        connection.on(WebcastEvent.GIFT, onGift);

        await connection.replay('WebcastGiftMessage', { giftId: '5655' });
        expect(onGift.mock.calls[0][0].extendedGiftInfo).toBeUndefined();

        await connection.fetchAvailableGifts();
        await connection.replay('WebcastGiftMessage', { giftId: '5655' });
        expect(onGift.mock.calls[1][0].extendedGiftInfo).toEqual(gifts[0]);
    });

    it('matches the string gift id of a decoded event against the numeric id of the gift list', async () => {
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new ReplayClient('creator');
        connection.webClient.roomId = '7300000000000000001';
        const onGift = vi.fn();
        connection.on(WebcastEvent.GIFT, onGift);
        await connection.fetchAvailableGifts();

        // Protobuf decodes the int64 gift id as a string, while the gift list JSON carries a number.
        await connection.replay('WebcastGiftMessage', { giftId: '5655' });
        await connection.replay('WebcastGiftMessage', { giftId: '9999' });
        expect(onGift.mock.calls[0][0].extendedGiftInfo).toEqual(gifts[0]);
        expect(onGift.mock.calls[1][0].extendedGiftInfo).toBeUndefined();
    });

    it('attaches extendedGiftInfo in the legacy client as well', async () => {
        vi.spyOn(RouteConfig, 'fetchRoomGifts').mockResolvedValue(gifts);
        const connection = new WebcastPushConnection('creator', {});
        connection.webClient.roomId = '7300000000000000001';
        const onGift = vi.fn();
        connection.on(WebcastEvent.GIFT, onGift);
        await connection.fetchAvailableGifts();

        await (connection as any).processProtoMessageFetchResult({
            messages: [{
                method: 'WebcastGiftMessage',
                payload: new Uint8Array(),
                decodedData: { type: 'WebcastGiftMessage', data: { giftId: '5655' } }
            }]
        });
        expect(onGift).toHaveBeenCalledOnce();
        expect(onGift.mock.calls[0][0].extendedGiftInfo).toEqual(gifts[0]);
    });
});
