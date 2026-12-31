import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { API_ENDPOINT } from '@/lib/config';
import { setServerDown } from '@/lib/server-status';

const TIMEOUT = 20 * 1000;

let authToken: Promise<string | null> = invoke<string | null>('token_get', {
    key: API_ENDPOINT,
}).catch(() => null);

export function getAuthToken(): Promise<string | null> {
    return authToken;
}

let tokenVersion = 0;
const tokenListeners = new Set<() => void>();

export function setAuthToken(token: string | null) {
    const previous = authToken;
    authToken = Promise.resolve(token);

    previous.then((old) => {
        if (old !== token) {
            tokenVersion++;
            tokenListeners.forEach((listener) => listener());
        }
    });
}

export function subscribeAuthToken(listener: () => void) {
    tokenListeners.add(listener);

    return () => {
        tokenListeners.delete(listener);
    };
}

export function getAuthTokenVersion() {
    return tokenVersion;
}

const appVersion: Promise<string | null> = getVersion().catch(() => null);

export async function clientHeaders(): Promise<Record<string, string>> {
    const version = await appVersion;

    return version ? { 'X-App-Version': version } : {};
}

async function authHeaders(): Promise<Record<string, string>> {
    const token = await authToken;

    return {
        ...(await clientHeaders()),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
}

export type PatchFile = {
    path: string;
    old?: string;
    new?: string;
    patch?: string;
};

export type Patch = {
    version: string;
    changelog: string;
    release: string;
    exe?: string;
    folder: string;
    zip_url: string;
    unzip_path?: string;
    files: PatchFile[];
    public?: boolean;
};

export type ProgressItem = { nazev: string; procenta: number; info?: string };

export type ProgressGroup = { title?: string; procenta: ProgressItem[] };

export type Game = {
    hra: string;
    steam: string;
    patches: Patch[];
    procenta: ProgressGroup[];
    popup?: string;
    pegi: number | string;
    pegi_info?: string;
    banner_url?: string;
    published?: boolean;
};

export type GameListItem = {
    id: number;
    hra: string;
    steam_id?: string | null;
    icon: string;
    hotovo: number;
    patch: boolean;
    patch_public?: boolean;
    published?: boolean;
};

export type LatestPatch = {
    game_id: number;
    name?: string;
    version: string;
    release: string;
    public?: boolean;
};

export type LatestVersions = { patches: LatestPatch[] };

export function isEarlyAccess(game: GameListItem): boolean {
    return (game.patch && game.patch_public === false) || game.published === false;
}

export type AppVersion = {
    version: string;
    link: string;
    links?: Record<string, string>;
};

type ErrorResponse = { error?: boolean; message?: string; response?: string };

export class ApiError extends Error {}

async function get<T>(path: string): Promise<T> {
    const response = await fetch(API_ENDPOINT + path, {
        headers: await authHeaders(),
        signal: AbortSignal.timeout(TIMEOUT),
    });
    const data = (await response.json()) as T &
        ErrorResponse;

    if (data.error) {
        throw new ApiError(data.message ?? data.response ?? 'Neznámá chyba.');
    }

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }

    return data;
}


async function getRequired<T>(path: string): Promise<T> {
    try {
        const data = await get<T>(path);
        setServerDown(false);

        return data;
    } catch (e) {
        if (navigator.onLine && !(e instanceof ApiError)) {
            setServerDown(true);
        }

        throw e;
    }
}

export const api = {
    games: () => getRequired<{ games: GameListItem[] }>('get/games'),
    game: async (id: string | number): Promise<Game | undefined> => {
        const { game } = await getRequired<{ game?: Game | [] }>(
            `get/game?id=${encodeURIComponent(id)}`,
        );
        return Array.isArray(game) ? undefined : game;
    },
    latestVersions: () => get<LatestVersions>('get/latest-versions'),
    appVersion: () => get<AppVersion>('version'),
    messages: () => get<{ messages?: unknown }>('get/messages'),
};

export function serverUrl(url: string): string {
    if (/^https?:\/\//i.test(url)) {
        return url;
    }

    if (url.startsWith('//')) {
        return `https:${url}`;
    }

    return API_ENDPOINT.replace('app/', '') + url.replace(/^\/+/, '');
}

export async function sendInstallLog(
    endpoint: 'post/log' | 'post/error',
    body: unknown,
): Promise<void> {
    const response = await fetch(API_ENDPOINT + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(
            'Při odesílání došlo k chybě. Odpověď ze serveru byla chybná.',
        );
    }

    const data: unknown = await response.json();

    if (typeof data !== 'object' || data === null) {
        throw new Error(
            'Při odesílání došlo k chybě. Odpověď ze serveru byla chybná.',
        );
    }

    if ((data as ErrorResponse).error === true) {
        throw new Error('Při odesílání došlo k chybě.');
    }
}
