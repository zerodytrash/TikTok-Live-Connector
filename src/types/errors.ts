/**
 * Minimal structural type for the response object passed to {@link SignatureRateLimitError}.
 * Avoids depending on axios's declaration files (which the library no longer ships at runtime).
 */
type RateLimitedResponse = {
    headers: Record<string, unknown>;
};

class ConnectError extends Error {
    constructor(message: string) {
        super(message);
    }
}

export class InvalidUniqueIdError extends Error {
}

type InvalidResponseErrorConfig = {
    routeId: string;
    requestErr?: Error
}

type InvalidRequestErrorConfig = {
    routeId: string;
}


export class InvalidResponseError extends Error {
    constructor(
        public readonly config: InvalidResponseErrorConfig,
        ...args: string[]
    ) {
        super(`[${config.routeId}] ${args.join(' ')}`);
    }
}

type InvalidResponseCompositeErrorConfig = {
    routeId: string;
    requestErrs?: Error[]
}

/**
 * Thrown when every enabled source of a composite lookup failed. The message summarises the failure and lists
 * each source's own error message so the cause (for example, an Euler Stream permission error) is visible
 * without inspecting `config.requestErrs`.
 */
export class InvalidResponseCompositeError extends Error {
    constructor(
        public readonly config: InvalidResponseCompositeErrorConfig,
        ...args: string[]
    ) {
        super(InvalidResponseCompositeError.formatMessage(config, args.join(' ')));
    }

    private static formatMessage(config: InvalidResponseCompositeErrorConfig, summary: string): string {
        const causes = (config.requestErrs ?? []).map((err, idx) => {
            const message = err instanceof Error ? err.message : String(err);
            return `\n  ${idx + 1}. ${message}`;
        });

        return `[${config.routeId}] ${summary}${causes.join('')}`;
    }
}

export class InvalidRequestError extends Error {
    constructor(
        public readonly config: InvalidRequestErrorConfig,
        ...args: string[]
    ) {
        super(`[${config.routeId}] ${args.join(' ')}`);
    }
}

export class AlreadyConnectingError extends ConnectError {
}

export class AlreadyConnectedError extends ConnectError {
}

export class UserOfflineError extends ConnectError {
}

export class ConnectTimeoutError extends ConnectError {

}

/**
 * Thrown by `connect()` when `disconnect()` was called while the connection attempt was still in progress.
 */
export class ConnectCancelledError extends ConnectError {
}

export class InvalidSchemaNameError extends Error {
}

export class SchemaDecodeError extends Error {

}

export class TikTokLiveError extends Error {
    constructor(message: string) {
        super(message);
        this.name = this.constructor.name;
    }
}

export enum ErrorReason {
    RATE_LIMIT = 'Rate Limited',
    CONNECT_ERROR = 'Connect Error',
    EMPTY_PAYLOAD = 'Empty Payload',
    SIGN_NOT_200 = 'Sign Error',
    EMPTY_COOKIES = 'Empty Cookies',
    PREMIUM_FEATURE = 'Premium Feature',
    AUTHENTICATED_WS = 'Authenticated WS'
}


export class SignAPIError extends TikTokLiveError {
    public reason: ErrorReason;
    public readonly requestId?: string;
    public readonly agentId?: string;

    constructor(
        reason: ErrorReason,
        requestId?: string,
        agentId?: string,
        ...args: (string | Error | undefined)[]
    ) {
        super([`[${reason}]`, ...args.filter((a) => a !== undefined).map((a) => a instanceof Error ? a.message : a)].join(' '));
        this.reason = reason;
        this.requestId = requestId;
        this.agentId = agentId;
    }

    public static formatSignServerMessage(message: string): string {
        message = message.trim();
        const headerText = ' SIGN SERVER MESSAGE ';

        // The box is as wide as the message, but never narrower than its own header
        const innerWidth = Math.max(message.length + 2, headerText.length);
        const dashes = innerWidth - headerText.length;
        const leftDashes = Math.floor(dashes / 2);

        const footer = '+' + '-'.repeat(innerWidth) + '+';
        const header = '+' + '-'.repeat(leftDashes) + headerText + '-'.repeat(dashes - leftDashes) + '+';
        const prefix = '|' + ' '.repeat(innerWidth) + '|';
        const body = '| ' + message.padEnd(innerWidth - 2) + ' |';

        return `\n\t${prefix}\n\t${header}\n\t${body}\n\t${footer}\n`;
    }
}

export class SignatureRateLimitError extends SignAPIError {
    public readonly retryAfter: number;
    public readonly resetTime?: number;

    constructor(apiMessage: string | undefined, formatStr: string, response: RateLimitedResponse) {
        const retryAfter = SignatureRateLimitError.calculateRetryAfter(response);
        const resetTime = SignatureRateLimitError.calculateResetTime(response);
        const logId = SignatureRateLimitError.readHeader(response, 'x-log-id');
        const agentId = SignatureRateLimitError.readHeader(response, 'x-agent-id');

        const formattedMsg = formatStr.replace('%s', retryAfter.toString());
        const args: string[] = [formattedMsg];

        if (apiMessage) {
            const serverMsg = SignAPIError.formatSignServerMessage(apiMessage);
            args.push(serverMsg);
        }

        super(ErrorReason.RATE_LIMIT, logId, agentId, ...args);

        this.retryAfter = retryAfter;
        this.resetTime = resetTime;
    }

    private static readHeader(response: RateLimitedResponse, name: string): string | undefined {
        const value = response.headers[name];
        return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
    }

    private static calculateRetryAfter(response: RateLimitedResponse): number {
        const retryAfter = parseInt(SignatureRateLimitError.readHeader(response, 'retry-after') || '0');
        return retryAfter * 1000;
    }

    private static calculateResetTime(response: RateLimitedResponse): number | undefined {
        const value = SignatureRateLimitError.readHeader(response, 'x-ratelimit-reset');
        return value ? parseInt(value) * 1000 : undefined;
    }

}

export class SignatureMissingTokensError extends SignAPIError {
    constructor(...args: string[]) {
        super(ErrorReason.EMPTY_PAYLOAD, undefined, undefined, ...args);
    }
}

export class PremiumFeatureError extends SignAPIError {

    /**
     * @param apiMessage Message from the sign server, shown in a box after the other text. The server does not
     *                   always send one, and `SIGN_SERVER_MESSAGE_DISABLED` suppresses it, so it may be absent.
     * @param args Further text for the error message
     */
    constructor(apiMessage: string | null | undefined, ...args: string[]) {
        if (typeof apiMessage === 'string' && apiMessage.trim()) {
            args.push(SignAPIError.formatSignServerMessage(apiMessage));
        }
        super(ErrorReason.PREMIUM_FEATURE, undefined, undefined, ...args);
    }
}

export class AuthenticatedWebSocketConnectionError extends SignAPIError {
    constructor(...args: string[]) {
        super(ErrorReason.AUTHENTICATED_WS, undefined, undefined, ...args);
    }
}

