import { describe, expect, it } from 'vitest';
import { fetchRoomInfoFromEulerRoute } from '@/lib/web/routes/euler/fetch-room-info-euler';
import { createAxiosResponse, createMockApiClients, createMockEulerClient, createMockWebClient, TEST_UNIQUE_ID } from '../../lib';

describe('fetchRoomInfoFromEulerRoute', () => {
    it('delegates to the euler premium client', async () => {
        const webClient = createMockWebClient();
        const apiClient = createMockEulerClient();
        const apiClients = createMockApiClients({ tiktokLive: apiClient });
        const responseBody = {
            ok: true,
            room_id: '7140000000000000001'
        };

        apiClient.anchors.retrieveRoomInfo.mockResolvedValue(createAxiosResponse(responseBody));

        await expect(fetchRoomInfoFromEulerRoute({ webClient, apiClients, uniqueId: TEST_UNIQUE_ID })).resolves.toEqual(responseBody);
        // (creatorId, creatorIdType, xImageSource, options)
        expect(apiClient.anchors.retrieveRoomInfo).toHaveBeenCalledWith(TEST_UNIQUE_ID, undefined, undefined, undefined);
    });
});
