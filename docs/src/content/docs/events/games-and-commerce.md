---
title: Games, commerce, and partnerships
description: Games, commerce, and partnerships events, payloads, and dispatch behavior.
---

These protocol messages are available as subscriptions. Their detailed business workflows remain outside the connector; consult the schema for the exact fields and preserve unknown subtypes.

Each entry below lists the listener alias and payload type. Field lists are selected schema fields, not guarantees that every nested value will be populated. The [protobuf reference](/schema/) contains the full message definitions.

Replace `creator_username` with a live creator. Each example registers its listener before connecting.

## Oec live shopping

**Subscribe:** `WebcastEvent.OEC_LIVE_SHOPPING` or `"oecLiveShopping"`

**Payload:** `WebcastOecLiveShoppingMessage`

A live-shopping protocol message. The connector does not fetch a complete shop catalog or execute a purchase.

Schema fields include `actionType`, `liveProductNumber`, `popProduct`, `traceInfo`, `hotTags`, `atmosphereTagInfo`, `livePermissionInfo`, `productSnapShot`.

```ts
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username', {});
connection.on(WebcastEvent.OEC_LIVE_SHOPPING, (event) => {
    const product = event.popProduct;
    if (product) console.log({ title: product.title, price: product.price, url: product.openUrl });
});
await connection.connect();
```

Every live-shopping message also emits exactly one `shop*` event, chosen by its `actionType` (`OecLiveShoppingMessageActionType`). The payload is the same `WebcastOecLiveShoppingMessage`; do not double-count if you listen to both.

| `actionType` | Event |
| --- | --- |
| `SET_POP_PRODUCT`, `PIN_PRODUCT_LIST` | [`shopProduct`](#shop-product) |
| `CANCEL_PIN_PRODUCT`, `CANCEL_PIN_PRODUCT_LIST` | [`shopProductRemove`](#shop-product-remove) |
| `LIVE_PRODUCT_NUMBER_CHANGE`, `CHANGE_BAG_PRODUCT_ORDER`, `REFRESH_LIVE_BAG`, `REFRESH_LIVE_BAG_SPECIFIC_PRODUCTS` | [`shopProductList`](#shop-product-list) |
| `BAG_PRODUCT_STOCK_CHANGE` | [`shopInventory`](#shop-inventory) |
| `BAG_PRODUCT_META_INFO_CHANGE` | [`shopProductImage`](#shop-product-image) |
| Any other value | [`shopRaw`](#shop-raw) |

## Shop product

**Subscribe:** `WebcastEvent.SHOP_PRODUCT` or `"shopProduct"`

**Payload:** `WebcastOecLiveShoppingMessage`

The host pinned a product card. Read the card from `popProduct`; TikTok often sends only `productId`, with `title`, `price`, and `imageUrl` empty.

Schema fields include `actionType`, `popProduct`, `cardType`, `pinCardDelayTime`, `traceInfo`.

```ts
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username', {});
connection.on(WebcastEvent.SHOP_PRODUCT, (event) => {
    console.log('pinned product', event.popProduct?.productId, event.popProduct?.title);
});
await connection.connect();
```

## Shop product remove

**Subscribe:** `WebcastEvent.SHOP_PRODUCT_REMOVE` or `"shopProductRemove"`

**Payload:** `WebcastOecLiveShoppingMessage`

A pinned product card was taken down. `popProduct.productStatus` carries the card's state when TikTok supplies it.

Schema fields include `actionType`, `popProduct`, `cardType`, `anchorPinCardResetType`, `traceInfo`.

## Shop product list

**Subscribe:** `WebcastEvent.SHOP_PRODUCT_LIST` or `"shopProductList"`

**Payload:** `WebcastOecLiveShoppingMessage`

The room's product list changed: its size, its order, or a request to refresh it. The message does not carry the list itself.

Schema fields include `actionType`, `liveProductNumber`, `refreshLiveBagInfo`, `dispersionInfo`, `traceInfo`.

## Shop inventory

**Subscribe:** `WebcastEvent.SHOP_INVENTORY` or `"shopInventory"`

**Payload:** `WebcastOecLiveShoppingMessage`

Stock changed for a product in the room's list. The product is identified by `productSnapShot.productId`, with its stock state in `productSnapShot.stockType`.

Schema fields include `actionType`, `productSnapShot`, `traceInfo`.

```ts
import { StockType, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username', {});
connection.on(WebcastEvent.SHOP_INVENTORY, (event) => {
    const snapshot = event.productSnapShot;
    if (snapshot) console.log(snapshot.productId, StockType[snapshot.stockType]);
});
await connection.connect();
```

## Shop product image

**Subscribe:** `WebcastEvent.SHOP_PRODUCT_IMAGE` or `"shopProductImage"`

**Payload:** `WebcastOecLiveShoppingMessage`

A product's listing details were refreshed, such as its cover image or title. Read them from `productSnapShot`.

Schema fields include `actionType`, `productSnapShot`, `traceInfo`.

## Shop raw

**Subscribe:** `WebcastEvent.SHOP_RAW` or `"shopRaw"`

**Payload:** `WebcastOecLiveShoppingMessage`

Every live-shopping message whose `actionType` has no dedicated `shop*` event: hot tags, flash sales, promotions, campaign banners, vouchers, permission changes, and values the schema does not name yet. Branch on `actionType` and expect the set to change.

## Shop billboard

**Subscribe:** `WebcastEvent.SHOP_BILLBOARD` or `"shopBillboard"`

**Payload:** `WebcastOecLiveBillboardMessage`

The room's shop billboards changed: promotions, sale banners, and buyer guarantees such as delivery, return, and payment promises. `currentDisplayBillboards` lists what is on display and `operatedBillboards` what this message changed.

Schema fields include `actionType`, `triggerSource`, `bornTimeMs`, `currentDisplayBillboards`, `operatedBillboards`, `popUp`, `needRequestRefresh`.

```ts
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const connection = new TikTokLiveConnection('creator_username', {});
connection.on(WebcastEvent.SHOP_BILLBOARD, (event) => {
    for (const billboard of event.currentDisplayBillboards) console.log(billboard.id, billboard.title);
});
await connection.connect();
```

## Oec live manager

**Subscribe:** `WebcastEvent.OEC_LIVE_MANAGER` or `"oecLiveManager"`

**Payload:** `WebcastOecLiveManagerMessage`

A live-shop manager message: purchases, subscriptions, giveaways, demo requests, violations, and auction results, selected by `messageType`. TikTok addresses it to the seller's tools, so many rooms never emit it.

Schema fields include `messageType`, `purchaseProductInfo`, `subscriptionInfo`, `giveawayInfo`, `askDemoInfo`, `violationInfo`, `auctionResult`, `auctionActivityData`.

## Live game intro

**Subscribe:** `WebcastEvent.LIVE_GAME_INTRO` or `"liveGameIntro"`

**Payload:** `WebcastLiveGameIntroMessage`

A live-game introduction payload. Receiving it is separate from a game-ranking notification.

Schema fields include `content`, `hasRankInfo`.

## Partnership drops update

**Subscribe:** `WebcastEvent.PARTNERSHIP_DROPS_UPDATE` or `"partnershipDropsUpdate"`

**Payload:** `WebcastPartnershipDropsUpdateMessage`

A partnership drops update payload. Check its state and campaign context rather than treating it as a reward claim.

Schema fields include `changeMode`, `dropsId`, `taskId`, `eventId`, `anchorUid`.

## Partnership game offline

**Subscribe:** `WebcastEvent.PARTNERSHIP_GAME_OFFLINE` or `"partnershipGameOffline"`

**Payload:** `WebcastPartnershipGameOfflineMessage`

A partnership game-offline payload. It is not the creator's STREAM_END event.

Schema fields include `offlineGameList`.

## Partnership punish

**Subscribe:** `WebcastEvent.PARTNERSHIP_PUNISH` or `"partnershipPunish"`

**Payload:** `WebcastPartnershipPunishMessage`

A partnership punishment payload. It is distinct from battle punishment completion.

Schema fields include `punishInfo`.
