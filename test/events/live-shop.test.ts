import { describe, expect, it, vi } from 'vitest';
import {
    BaseProtoMessage,
    OecLiveShoppingMessageActionType,
    ProtoMessageFetchResult,
    TikTokLiveConnection,
    WebcastEvent,
    WebcastOecLiveBillboardMessage,
    WebcastOecLiveManagerMessage,
    WebcastOecLiveShoppingMessage,
    WebcastShopEvent,
    createBaseWebcastPushFrame,
    deserializeWebSocketMessage
} from '@/index';

const SHOP_EVENTS: WebcastShopEvent[] = [
    WebcastEvent.SHOP_PRODUCT,
    WebcastEvent.SHOP_PRODUCT_REMOVE,
    WebcastEvent.SHOP_PRODUCT_LIST,
    WebcastEvent.SHOP_INVENTORY,
    WebcastEvent.SHOP_PRODUCT_IMAGE,
    WebcastEvent.SHOP_RAW
];

class ReplayClient extends TikTokLiveConnection {
    async replay(method: string, payload: Uint8Array) {
        const message = { ...BaseProtoMessage.decode(new Uint8Array()), method, payload: Buffer.from(payload) };
        const response = { ...ProtoMessageFetchResult.decode(new Uint8Array()), messages: [message] };
        const decoded = await deserializeWebSocketMessage(createBaseWebcastPushFrame({
            payload: Buffer.from(ProtoMessageFetchResult.encode(response).finish())
        }).finish());

        await this.processProtoMessageFetchResult(decoded.protoMessageFetchResult!);
    }
}

describe('Live shop events', () => {
    it.each([
        [OecLiveShoppingMessageActionType.SET_POP_PRODUCT, WebcastEvent.SHOP_PRODUCT],
        [OecLiveShoppingMessageActionType.PIN_PRODUCT_LIST, WebcastEvent.SHOP_PRODUCT],
        [OecLiveShoppingMessageActionType.CANCEL_PIN_PRODUCT, WebcastEvent.SHOP_PRODUCT_REMOVE],
        [OecLiveShoppingMessageActionType.CHANGE_BAG_PRODUCT_ORDER, WebcastEvent.SHOP_PRODUCT_LIST],
        [OecLiveShoppingMessageActionType.BAG_PRODUCT_STOCK_CHANGE, WebcastEvent.SHOP_INVENTORY],
        [OecLiveShoppingMessageActionType.BAG_PRODUCT_META_INFO_CHANGE, WebcastEvent.SHOP_PRODUCT_IMAGE],
        [OecLiveShoppingMessageActionType.SET_PRODUCT_HOT_TAG, WebcastEvent.SHOP_RAW]
    ] as const)('emits action type %i as %s and as oecLiveShopping', async (actionType, expected) => {
        const client = new ReplayClient('fixture_host', {});
        const listeners = new Map(SHOP_EVENTS.map((event) => [event, vi.fn()]));
        const onShopping = vi.fn();
        listeners.forEach((listener, event) => client.on(event, listener));
        client.on(WebcastEvent.OEC_LIVE_SHOPPING, onShopping);

        await client.replay('WebcastOecLiveShoppingMessage', WebcastOecLiveShoppingMessage.encode({
            ...WebcastOecLiveShoppingMessage.decode(new Uint8Array()),
            actionType
        }).finish());

        for (const [event, listener] of listeners) {
            expect(listener).toHaveBeenCalledTimes(event === expected ? 1 : 0);
        }

        expect(listeners.get(expected)).toHaveBeenCalledWith(expect.objectContaining({ actionType }));
        expect(onShopping).toHaveBeenCalledTimes(1);
    });

    it('emits the billboard and manager messages under their own events', async () => {
        const client = new ReplayClient('fixture_host', {});
        const onBillboard = vi.fn();
        const onManager = vi.fn();
        client.on(WebcastEvent.SHOP_BILLBOARD, onBillboard);
        client.on(WebcastEvent.OEC_LIVE_MANAGER, onManager);

        await client.replay('WebcastOecLiveBillboardMessage', WebcastOecLiveBillboardMessage.encode({
            ...WebcastOecLiveBillboardMessage.decode(new Uint8Array()),
            bornTimeMs: '1767139200000'
        }).finish());
        await client.replay('WebcastOecLiveManagerMessage', WebcastOecLiveManagerMessage.encode(
            WebcastOecLiveManagerMessage.decode(new Uint8Array())
        ).finish());

        expect(onBillboard).toHaveBeenCalledWith(expect.objectContaining({ bornTimeMs: '1767139200000' }));
        expect(onManager).toHaveBeenCalledTimes(1);
    });
});
