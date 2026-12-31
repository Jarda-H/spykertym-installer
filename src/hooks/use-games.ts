import { useEffect, useRef, useState } from 'react';
import { useAuthVersion } from '@/hooks/use-auth';
import { useOnline } from '@/hooks/use-online';
import { useServerDown } from '@/hooks/use-server-down';
import type { GameListItem } from '@/lib/api';
import { api } from '@/lib/api';
import { offlineCache } from '@/lib/offline-cache';
import { setServerDown } from '@/lib/server-status';

export function useGames(): GameListItem[] | null {
    const [games, setGames] = useState<GameListItem[] | null>(null);
    const online = useOnline();
    const serverDown = useServerDown();
    const authVersion = useAuthVersion();
    const loaded = useRef<number | null>(null);

    useEffect(() => {
        if (loaded.current === authVersion) {
            return;
        }

        if (!online || serverDown) {
            setGames((current) => current ?? offlineCache.games());

            return;
        }

        api.games()
            .then((data) => {
                if (!data.games) {
                    throw new Error('Server neposlal seznam her');
                }

                const sorted = [...data.games].sort((a, b) =>
                    a.hra.localeCompare(b.hra),
                );
                loaded.current = authVersion;
                setGames(sorted);
                offlineCache.saveGames(sorted);
            })
            .catch((e) => {
                console.error('Seznam her nelze načíst:', e);
                if (navigator.onLine) {
                    setServerDown(true);
                }
            });
    }, [online, serverDown, authVersion]);

    return games;
}
