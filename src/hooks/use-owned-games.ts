import { useEffect, useState } from 'react';
import type { GameListItem } from '@/lib/api';
import { findOwnedGames } from '@/lib/game-path';

export function useOwnedGames(games: GameListItem[] | null): GameListItem[] | null {
    const [owned, setOwned] = useState<GameListItem[] | null>(null);

    useEffect(() => {
        if (!games) {
            return;
        }

        let ignore = false;

        const search = () => {
            findOwnedGames(games)
                .catch((e) => {
                    console.error('Hry v počítači nelze zjistit:', e);

                    return [];
                })
                .then((found) => {
                    if (!ignore) {
                        setOwned(found);
                    }
                });
        };

        search();
        // a game may have been installed meanwhile
        window.addEventListener('focus', search);

        return () => {
            ignore = true;
            window.removeEventListener('focus', search);
        };
    }, [games]);

    return owned;
}
