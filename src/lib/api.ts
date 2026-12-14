import { API_ENDPOINT } from '@/lib/config';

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
};

export type GameListItem = {
    id: number;
    hra: string;
    icon: string;
    hotovo: number;
    patch: boolean;
};

export type LatestVersions = {
    patches: {
        game_id: number;
        name?: string;
        version: string;
        release: string;
    }[];
};

export type AppVersion = {
    version: string;
    link: string;
    links?: Record<string, string>;
};

type ErrorResponse = { error?: boolean; message?: string; response?: string };

export class ApiError extends Error {}

async function get<T>(path: string): Promise<T> {
    const data = (await (await fetch(API_ENDPOINT + path)).json()) as T &
        ErrorResponse;

    if (data.error) {
        throw new ApiError(data.message ?? data.response ?? 'Neznámá chyba.');
    }

    return data;
}

export const api = {
    games: () => get<{ games: GameListItem[] }>('get/games'),
    game: async (id: string | number): Promise<Game | undefined> => {
        const { game } = await get<{ game?: Game | [] }>(
            `get/game?id=${encodeURIComponent(id)}`,
        );
        return Array.isArray(game) ? undefined : game;
    },
    latestVersions: () => get<LatestVersions>('get/latest-versions'),
    appVersion: () => get<AppVersion>('version'),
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
        headers: { 'Content-Type': 'application/json' },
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
