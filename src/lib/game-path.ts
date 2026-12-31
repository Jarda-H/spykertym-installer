import { invoke } from '@tauri-apps/api/core';
import type { Game, GameListItem } from '@/lib/api';
import { debugPrint } from '@/lib/config';
import { hasGameExe, normalizePath } from '@/lib/game-files';
import { steamAppId } from '@/lib/steam';
import { simplify } from '@/lib/utils';

type Store = 'steam' | 'epic' | 'gog';

type StoreGame = {
    store: Store;
    steam_id: string | null;
    name: string | null;
    path: string;
};

// the most reliable first
const MATCHES = ['steamId', 'sameName', 'similarName'] as const;

type Match = (typeof MATCHES)[number];

export type GameInstall = { store: Store; path: string; steamId: string | null };

export const STORE_NAMES: Record<Store, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    gog: 'GOG',
};

function trimPath(path: string): string {
    return normalizePath(path).replace(/\/+$/, '');
}

function folderParts(folder: string | undefined): string[] {
    return normalizePath(folder ?? '').split('/').filter(Boolean);
}

function possibleRoots(path: string, game: Game): string[] {
    const subfolders = game.patches
        .map(({ folder }) => folderParts(folder).slice(1).join('/'))
        .filter(Boolean)
        .map((subfolder) => `${path}/${subfolder}`);

    return [...new Set([...subfolders, path])];
}

// only sure matches, the files are not checked here
export async function findOwnedGames(
    games: GameListItem[],
): Promise<GameListItem[]> {
    const installed = await invoke<StoreGame[]>('get_store_games');
    const steamIds = new Set(installed.map(({ steam_id }) => steam_id));
    const names = new Set(installed.map(({ name }) => simplify(name ?? '')));

    return games.filter(
        (game) =>
            game.patch &&
            ((game.steam_id && steamIds.has(game.steam_id)) ||
                names.has(simplify(game.hra))),
    );
}

export async function findGameInstalls(game: Game): Promise<GameInstall[]> {
    if (!game.patches.length) {
        return [];
    }

    const steamId = steamAppId(game.steam);
    const wanted = [
        game.hra,
        ...game.patches.map(({ folder }) => folderParts(folder)[0]),
    ]
        .map((name) => simplify(name ?? ''))
        .filter(Boolean);

    const matchOf = ({ steam_id, name, path }: StoreGame): Match | null => {
        if (steamId && steam_id === steamId) {
            return 'steamId';
        }

        const names = [name ?? '', path.split('/').pop() ?? '']
            .map(simplify)
            .filter(Boolean);

        if (names.some((n) => wanted.includes(n))) {
            return 'sameName';
        }

        const isSimilar = names.some((n) =>
            wanted.some((w) => n.startsWith(w) || w.startsWith(n)),
        );

        return isSimilar ? 'similarName' : null;
    };

    try {
        const installed = (await invoke<StoreGame[]>('get_store_games'))
            .map((install) => ({ ...install, path: trimPath(install.path) }))
            .map((install) => ({ ...install, match: matchOf(install) }));
        const candidates = MATCHES.flatMap((match) =>
            installed.filter((install) => install.match === match),
        );
        const found = new Map<string, GameInstall>();

        for (const { store, path, steam_id } of candidates) {
            for (const root of possibleRoots(path, game)) {
                if (await hasGameExe(root, game)) {
                    // two launchers may know the same folder
                    const key = root.toLowerCase();

                    if (!found.has(key)) {
                        found.set(key, { store, path: root, steamId: steam_id });
                    }

                    break;
                }
            }
        }

        if (found.size) {
            return [...found.values()];
        }

        return candidates
            .filter((install) => install.match === 'steamId')
            .map(({ store, path, steam_id }) => ({ store, path, steamId: steam_id }));
    } catch (e) {
        debugPrint('[stores] Could not read installed games:', e);

        return [];
    }
}
