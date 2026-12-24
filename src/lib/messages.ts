import { API_ENDPOINT } from '@/lib/config';
import { daysSinceFirstRun } from '@/lib/first-run';

const TYPES = ['info', 'warning', 'news', 'contest'] as const;

export type MessageType = (typeof TYPES)[number];

export type ServerMessage = {
    id: string;
    type: MessageType;
    title: string;
    text: string;
    url: string | null;
    button: string;
    until: number | null;
    dismissible: boolean;
    gameId: string | null;
    minDays: number;
};

const DISMISSED_KEY = 'dismissed-messages';
const DISMISSED_LIMIT = 100;

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

// only our own web, whatever the server sends
function safeUrl(value: unknown): string | null {
    try {
        const url = new URL(text(value));
        const isOurs =
            url.protocol === 'https:' &&
            (url.hostname === 'spykertym.cz' ||
                url.hostname.endsWith('.spykertym.cz'));

        return isOurs || url.origin === new URL(API_ENDPOINT).origin
            ? url.href
            : null;
    } catch {
        return null;
    }
}

function parseMessage(value: unknown): ServerMessage | null {
    if (typeof value !== 'object' || value === null) {
        return null;
    }

    const data = value as Record<string, unknown>;
    const id = String(data.id ?? '');
    const title = text(data.title);
    const body = text(data.text);

    if (!id || (!title && !body)) {
        return null;
    }

    const until = Date.parse(text(data.until));

    return {
        id,
        type: TYPES.find((type) => type === data.type) ?? 'info',
        title,
        text: body,
        url: safeUrl(data.url),
        button: text(data.button) || 'Více informací',
        until: Number.isNaN(until) ? null : until,
        dismissible: data.dismissible !== false,
        gameId: data.game_id == null ? null : String(data.game_id),
        minDays: Number(data.min_days) || 0,
    };
}

export function parseMessages(value: unknown): ServerMessage[] {
    return Array.isArray(value)
        ? value.map(parseMessage).filter((message) => message !== null)
        : [];
}

export function activeMessages(
    messages: ServerMessage[],
    dismissed: string[],
): ServerMessage[] {
    return messages.filter(
        (message) =>
            (message.until === null || message.until > Date.now()) &&
            daysSinceFirstRun() >= message.minDays &&
            !(message.dismissible && dismissed.includes(message.id)),
    );
}

export function readDismissed(): string[] {
    try {
        const ids: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');

        return Array.isArray(ids) ? ids.map(String) : [];
    } catch {
        return [];
    }
}

export function saveDismissed(ids: string[]) {
    localStorage.setItem(
        DISMISSED_KEY,
        JSON.stringify(ids.slice(-DISMISSED_LIMIT)),
    );
}
