---
title: Gifts and streaks
description: Read gifts, handle cumulative streak counts, and fetch gift metadata.
---

`WebcastEvent.GIFT` delivers a `WebcastGiftMessage`. Useful fields include `giftId`, `repeatCount`, `repeatEnd`, `groupId`, `user`, `toUser`, and the optional `gift` message.

## Count a streak once

For streakable gifts (`gift.type === 1`), TikTok can send multiple updates while the streak grows. `repeatCount` is the cumulative count for that update. Counting every update as an additional `repeatCount` overcounts the streak.

```ts
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username', {});
connection.on(WebcastEvent.GIFT, (event) => {
    if (!event.gift) return;
    if (event.gift.type === 1 && event.repeatEnd !== 1) return;

    console.log({
        sender: event.user?.displayId,
        recipientId: event.toUser?.id,
        giftId: event.giftId,
        name: event.gift.name,
        count: event.repeatCount,
        diamondsPerGift: event.gift.diamondCount,
    });
});
await connection.connect();
```

If you show intermediate progress, update a streak's displayed count rather than adding the cumulative value repeatedly. `groupId`, sender, gift, and room context can help distinguish concurrent streaks. Do not assume a gift ID identifies a unique transaction.

The gift's diamond count is metadata, not a guaranteed cash payout. Regional pricing, platform accounting, and creator revenue are separate from this event.

## Gift metadata

`enableExtendedGiftInfo: true` fetches the available gift list before opening the socket. The client stores the array in `connection.availableGifts` and finds matching entries for `event.extendedGiftInfo`.

The public `fetchAvailableGifts()` method returns the list for the current `roomId` (resolving it first if it is not known yet) and caches it on `availableGifts`. It works before connecting:

```ts
import { TikTokLiveConnection } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username');
const gifts = await connection.fetchAvailableGifts();
console.log(gifts.length === connection.availableGifts?.length); // true
```

Once the list is cached, gift events carry `extendedGiftInfo` even when `enableExtendedGiftInfo` is off. Passing a `roomId` for a different room replaces the cached list.

`RoomGiftInfo` and `RoomGiftsResponse` are currently loose types. Check returned data before using it. Gift-list requests are sent unsigned first and signed only as a fallback; the signed request needs a sign-server plan that covers this endpoint. If both fail during `connect()`, the connection continues, `availableGifts` stays `null`, and the failure is emitted as an `error` event. A direct `fetchAvailableGifts()` call still rejects.

## Related events

Gift-panel changes, gift prompts, broadcast notices, restrictions, and goal updates have their own events. They are not additional paid gifts. See the [gift event reference](/events/gifts-and-goals/).
