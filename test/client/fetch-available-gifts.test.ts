import { describe, expect, it, vi } from 'vitest';
import { TikTokLiveConnection } from '@/lib/client';
import { RouteConfig } from '@/lib/web/config';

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
});
