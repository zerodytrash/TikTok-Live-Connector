import { WebcastRoomIdRouteResponse } from 'tiktok-live-api-sdk';
import { createRoute } from '@/lib/web/lib/route-wrapper';
import { WebcastHttpEulerRouteArgs } from '@/types/route';
import { EulerFetchRoute } from '@/lib/web/routes/routes';

export type FetchRoomIdFromEulerRouteParams = WebcastHttpEulerRouteArgs<{
    uniqueId: string
}>;

/**
 * Fetches a room ID from Euler Stream using the provided uniqueId.
 *
 * @param apiClients The Euler Stream API clients; this route uses `tiktokLive`.
 * @param uniqueId  The unique identifier (username) of the TikTok user whose room ID is being fetched.
 */
export const fetchRoomIdFromEulerRoute = createRoute<FetchRoomIdFromEulerRouteParams, WebcastRoomIdRouteResponse>(
    EulerFetchRoute.FETCH_ROOM_ID,
    async ({ apiClients, uniqueId, options }) => {

        const fetchResponse = await apiClients.tiktokLive
            .anchors
            .retrieveRoomId(uniqueId, undefined, options);

        return fetchResponse.data;
    }
);
