import { describe, expect, it } from 'vitest';
import { ErrorReason, PremiumFeatureError, SignAPIError } from '@/types/errors';

describe('PremiumFeatureError', () => {
    it('appends the provider message in a box', () => {
        const error = new PremiumFeatureError('Upgrade your plan.', 'Could not sign the request');

        expect(error.reason).toBe(ErrorReason.PREMIUM_FEATURE);
        expect(error.message).toContain('[Premium Feature] Could not sign the request');
        expect(error.message).toContain('SIGN SERVER MESSAGE');
        expect(error.message).toContain('| Upgrade your plan.');
    });

    it.each([undefined, null, '', '   '])('omits the box when the provider message is %j', (apiMessage) => {
        const error = new PremiumFeatureError(apiMessage, 'Could not sign the request');

        expect(error).toBeInstanceOf(PremiumFeatureError);
        expect(error.message).toBe('[Premium Feature] Could not sign the request');
    });
});

describe('SignAPIError.formatSignServerMessage', () => {
    it('keeps the existing layout for a message wider than the header', () => {
        expect(SignAPIError.formatSignServerMessage('Synthetic signing quota exceeded.')).toBe(
            '\n\t|                                   |' +
            '\n\t+------- SIGN SERVER MESSAGE -------+' +
            '\n\t| Synthetic signing quota exceeded. |' +
            '\n\t+-----------------------------------+\n'
        );
        expect(SignAPIError.formatSignServerMessage('This endpoint requires a plan!')).toBe(
            '\n\t|                                |' +
            '\n\t+----- SIGN SERVER MESSAGE ------+' +
            '\n\t| This endpoint requires a plan! |' +
            '\n\t+--------------------------------+\n'
        );
    });

    it('pads a message shorter than the header instead of throwing', () => {
        expect(SignAPIError.formatSignServerMessage('Forbidden')).toBe(
            '\n\t|                     |' +
            '\n\t+ SIGN SERVER MESSAGE +' +
            '\n\t| Forbidden           |' +
            '\n\t+---------------------+\n'
        );
    });
});
