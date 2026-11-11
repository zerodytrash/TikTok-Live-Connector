import { WebcastRoomInfoRouteResponse } from 'tiktok-live-api-sdk';
import { createRoute } from '@/lib/web/lib/route-wrapper';
import { WebcastHttpEulerRouteArgs } from '@/types/route';
import { EulerFetchRoute } from '@/lib/web/routes/routes';

export type FetchRoomInfoFromEulerRouteParams = WebcastHttpEulerRouteArgs<{
    uniqueId: string
}>;

/**
 * Fetches full room information (streamer info, stats, status) from Euler Stream's premium endpoint.
 *
 * @param apiClients The Euler Stream API clients; this route uses `tiktokLive`.
 * @param uniqueId  The unique identifier (username) of the TikTok user whose room info is being fetched.
 */
export const fetchRoomInfoFromEulerRoute = createRoute<FetchRoomInfoFromEulerRouteParams, WebcastRoomInfoRouteResponse>(
    EulerFetchRoute.FETCH_ROOM_INFO,
    async ({ apiClients, uniqueId, options }) => {

        const fetchResponse = await apiClients.tiktokLive
            .anchors
            .retrieveRoomInfo(uniqueId, undefined, undefined, options);

        return fetchResponse.data;
    }
);
