import { describe, expect, it } from 'vitest';
import { InvalidRequestError } from '@/types/errors';
import { fetchRoomGiftsRoute } from '@/lib/web/routes/base/fetch-room-gifts';
import { createMockWebClient, TEST_ROOM_ID } from '../../lib';

const gifts = [{ gift_id: 'rose' }];

describe('fetchRoomGiftsRoute', () => {
    it('returns the room gifts from a single unsigned request', async () => {
        const webClient = createMockWebClient();
        webClient.getJsonObjectFromWebcastApi.mockResolvedValue({ data: { gifts } });

        await expect(fetchRoomGiftsRoute({ webClient, roomId: TEST_ROOM_ID })).resolves.toEqual(gifts);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledTimes(1);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledWith(
            'gift/list/',
            { ...webClient.clientParams, room_id: TEST_ROOM_ID },
            false
        );
    });

    it('falls back to a signed request when the unsigned one returns no gifts', async () => {
        const webClient = createMockWebClient();
        webClient.getJsonObjectFromWebcastApi
            .mockResolvedValueOnce({ status_code: 1, data: {} })
            .mockResolvedValueOnce({ data: { gifts } });

        await expect(fetchRoomGiftsRoute({ webClient, roomId: TEST_ROOM_ID })).resolves.toEqual(gifts);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledTimes(2);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenLastCalledWith(
            'gift/list/',
            { ...webClient.clientParams, room_id: TEST_ROOM_ID },
            true
        );
    });

    it('falls back to a signed request when the unsigned one returns an empty list', async () => {
        const webClient = createMockWebClient();
        webClient.getJsonObjectFromWebcastApi
            .mockResolvedValueOnce({ data: { gifts: [] } })
            .mockResolvedValueOnce({ data: { gifts } });

        await expect(fetchRoomGiftsRoute({ webClient, roomId: TEST_ROOM_ID })).resolves.toEqual(gifts);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledTimes(2);
    });

    it('falls back to a signed request when the unsigned one throws', async () => {
        const webClient = createMockWebClient();
        webClient.getJsonObjectFromWebcastApi
            .mockRejectedValueOnce(new Error('HTTP 403'))
            .mockResolvedValueOnce({ data: { gifts } });

        await expect(fetchRoomGiftsRoute({ webClient, roomId: TEST_ROOM_ID })).resolves.toEqual(gifts);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledTimes(2);
    });

    it('reports the signed request error when both requests fail', async () => {
        const webClient = createMockWebClient();
        const signError = new Error('This endpoint requires a Business plan');
        webClient.getJsonObjectFromWebcastApi
            .mockRejectedValueOnce(new Error('HTTP 403'))
            .mockRejectedValueOnce(signError);

        await expect(fetchRoomGiftsRoute({ webClient, roomId: TEST_ROOM_ID })).rejects.toBe(signError);
    });

    it('falls back to the room id stored on the web client', async () => {
        const webClient = createMockWebClient({ roomId: TEST_ROOM_ID });
        webClient.getJsonObjectFromWebcastApi.mockResolvedValue({ data: { gifts } });

        await expect(fetchRoomGiftsRoute({ webClient })).resolves.toEqual(gifts);
        expect(webClient.getJsonObjectFromWebcastApi).toHaveBeenCalledWith(
            'gift/list/',
            { ...webClient.clientParams, room_id: TEST_ROOM_ID },
            false
        );
    });

    it('rejects when no room id is available', async () => {
        const webClient = createMockWebClient();

        await expect(fetchRoomGiftsRoute({ webClient })).rejects.toBeInstanceOf(InvalidRequestError);
        expect(webClient.getJsonObjectFromWebcastApi).not.toHaveBeenCalled();
    });
});
