import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAuthVersion } from '@/hooks/use-auth';
import { useOnline } from '@/hooks/use-online';
import { useServerDown } from '@/hooks/use-server-down';
import type { LatestPatch } from '@/lib/api';
import { api } from '@/lib/api';
import {
    isOutdated,
    parseInstalledPatches,
    readInstalledPatches,
    subscribeInstalledPatches,
} from '@/lib/installed-patches';

export type InstalledStatus = 'installed' | 'outdated';

export function useInstalledStatuses(): {
    statuses: Map<string, InstalledStatus>;
    latest: Map<string, LatestPatch> | null;
} {
    const online = useOnline();
    const serverDown = useServerDown();
    const authVersion = useAuthVersion();
    const raw = useSyncExternalStore(
        subscribeInstalledPatches,
        readInstalledPatches,
    );
    const installed = useMemo(() => parseInstalledPatches(raw), [raw]);
    const [latest, setLatest] = useState<Map<string, LatestPatch> | null>(null);

    useEffect(() => {
        if (!online || serverDown) {
            return;
        }

        let ignore = false;

        api.latestVersions()
            .then(({ patches }) => {
                if (!ignore) {
                    setLatest(new Map(patches.map((p) => [String(p.game_id), p])));
                }
            })
            .catch((e) => {
                console.error('Chyba při kontrole aktualizací češtin:', e);

                if (!ignore) {
                    setLatest((current) => current ?? new Map());
                }
            });

        return () => {
            ignore = true;
        };
    }, [online, serverDown, authVersion]);

    const statuses = useMemo(
        () =>
            new Map(
                installed.map((patch): [string, InstalledStatus] => {
                    const id = String(patch.game);
                    const version = latest?.get(id)?.version;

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

    return { statuses, latest };
}
