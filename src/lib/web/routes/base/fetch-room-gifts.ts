import { InvalidRequestError } from '@/types/errors';
import { createRoute } from '@/lib/web/lib/route-wrapper';
import { WebcastHttpRouteArgs } from '@/types/route';
import { BaseFetchRoute } from '@/lib/web/routes/routes';

export type RoomGiftsRouteParams = WebcastHttpRouteArgs<{ roomId?: string }>;
export type RoomGiftsResponse = any;

/**
 * Fetches the list of gifts available in a TikTok LIVE room directly from TikTok's webcast `gift/list/`
 * endpoint. The unsigned request is tried first: TikTok serves it for many clients, though this can depend
 * on IP reputation. The signed request, which needs a sign-server plan that covers this endpoint, is used
 * only when the unsigned one fails or returns no gifts. If `roomId` is not provided, the `roomId`
 * currently set on the `webClient` is used.
 *
 * @param webClient The HTTP client instance to use for the request.
 * @param roomId    The ID of the room whose gift list to fetch. Optional if the webClient has a roomId context.
 */
export const fetchRoomGiftsRoute = createRoute<RoomGiftsRouteParams, RoomGiftsResponse>(
    BaseFetchRoute.FETCH_ROOM_GIFTS,
    async ({ routeId, webClient, roomId = webClient.roomId }) => {

        if (!roomId) {
            throw new InvalidRequestError({ routeId }, 'Missing roomId. Please provide a roomId to the HTTP client.');
        }

        const params = {
            ...webClient.clientParams,
            room_id: roomId
        };

        // Unsigned first, so the list is available without a sign-server plan
        try {
            const unsigned = await webClient.getJsonObjectFromWebcastApi<RoomGiftsResponse>('gift/list/', params, false);
            const gifts = unsigned?.data?.gifts;
            if (Array.isArray(gifts) && gifts.length > 0) {
                return gifts;
            }
        } catch {
            // Fall through to the signed request, which reports its own error if it fails too
        }

        const response = await webClient.getJsonObjectFromWebcastApi<RoomGiftsResponse>('gift/list/', params, true);
        return response.data.gifts;
    }
);

