import type { Game, GameListItem } from '@/lib/api';
import { API_ENDPOINT } from '@/lib/config';

// Lets installed translations be launched and uninstalled without internet.
const PREFIX = `offline:${API_ENDPOINT}:`;

function read<T>(key: string): T | null {
    try {
        return JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as T;
    } catch {
        return null;
    }
}

function write(key: string, value: unknown) {
    try {
        localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) {
        console.error('Offline data nelze uložit:', e);
    }
}

export const offlineCache = {
    games: () => read<GameListItem[]>('games'),
    saveGames: (games: GameListItem[]) => write('games', games),
    game: (id: string) => read<Game>(`game:${id}`),
    saveGame: (id: string, game: Game) => write(`game:${id}`, game),
    removeGame: (id: string) => localStorage.removeItem(`${PREFIX}game:${id}`),
};
