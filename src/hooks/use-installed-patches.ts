import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import {
    isOutdated,
    parseInstalledPatches,
    readInstalledPatches,
    subscribeInstalledPatches,
} from '@/lib/installed-patches';

export type InstalledStatus = 'installed' | 'outdated';

export function useInstalledStatuses(): Map<string, InstalledStatus> {
    const online = useOnline();
    const raw = useSyncExternalStore(
        subscribeInstalledPatches,
        readInstalledPatches,
    );
    const installed = useMemo(() => parseInstalledPatches(raw), [raw]);
    const [latest, setLatest] = useState<Map<string, string> | null>(null);
    const shouldCheck = online && latest === null && installed.length > 0;

    useEffect(() => {
        if (!shouldCheck) {
            return;
        }

        let ignore = false;

        api.latestVersions()
            .then(({ patches }) => {
                if (!ignore) {
                    setLatest(
                        new Map(
                            patches.map((p) => [String(p.game_id), p.version]),
                        ),
                    );
                }
            })
            .catch((e) =>
                console.error('Chyba při kontrole aktualizací češtin:', e),
            );

        return () => {
            ignore = true;
        };
    }, [shouldCheck]);

    return useMemo(
        () =>
            new Map(
                installed.map((patch) => {
                    const id = String(patch.game);
                    const version = latest?.get(id);

                    return [
                        id,
                        version !== undefined && isOutdated(patch, version)
                            ? 'outdated'
                            : 'installed',
                    ];
                }),
            ),
        [installed, latest],
    );
}
