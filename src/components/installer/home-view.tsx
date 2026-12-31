import { EmptyState, Skeleton } from '@heroui/react';
import type { ReactNode } from 'react';
import { EarlyAccessChip } from '@/components/installer/early-access-chip';
import { SectionTitle } from '@/components/site/page-header';
import type { InstalledStatus } from '@/hooks/use-installed-patches';
import { useOwnedGames } from '@/hooks/use-owned-games';
import type { GameListItem, LatestPatch } from '@/lib/api';
import { isEarlyAccess } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { getInstalledPatch } from '@/lib/installed-patches';
import { gameIcon } from '@/lib/steam';

const NEWEST_COUNT = 6;

function GameCard({
    game,
    detail,
    onSelect,
}: {
    game: GameListItem;
    detail: string | null;
    onSelect: (id: string) => void;
}) {
    return (
        <button
            type="button"
            onClick={() => onSelect(String(game.id))}
            className="group w-full rounded-2xl p-2 text-left transition-colors hover:bg-surface-hover"
        >
            <img
                src={gameIcon(game.icon)}
                alt=""
                loading="lazy"
                className="aspect-[460/215] w-full rounded-xl object-cover"
            />
            <div className="space-y-1 px-1 pt-2">
                <p title={game.hra} className="truncate font-medium">
                    {game.hra}
                </p>
                {detail && <p className="text-xs text-muted">{detail}</p>}
                {isEarlyAccess(game) && <EarlyAccessChip />}
            </div>
        </button>
    );
}

function Section({
    title,
    games,
    detail,
    onSelect,
}: {
    title: string;
    games: GameListItem[];
    detail: (game: GameListItem) => string | null;
    onSelect: (id: string) => void;
}) {
    if (!games.length) {
        return null;
    }

    return (
        <section className="space-y-3">
            <SectionTitle className="px-2">{title}</SectionTitle>
            <Grid>
                {games.map((game) => (
                    <GameCard
                        key={game.id}
                        game={game}
                        detail={detail(game)}
                        onSelect={onSelect}
                    />
                ))}
            </Grid>
        </section>
    );
}

function Grid({ children }: { children: ReactNode }) {
    return (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
            {children}
        </div>
    );
}

export function HomeView({
    games,
    statuses,
    latest,
    canLoad,
    onSelect,
}: {
    games: GameListItem[] | null;
    statuses: Map<string, InstalledStatus>;
    latest: Map<string, LatestPatch> | null;
    canLoad: boolean;
    onSelect: (id: string) => void;
}) {
    const owned = useOwnedGames(games);
    const loading = games
        ? owned === null || (latest === null && canLoad)
        : canLoad;

    if (loading) {
        return (
            <main className="min-w-0 flex-1 overflow-hidden p-6">
                <Grid>
                    {Array.from({ length: 6 }, (_, i) => (
                        <Skeleton key={i} className="h-40 rounded-2xl" />
                    ))}
                </Grid>
            </main>
        );
    }

    const all = games ?? [];
    const latestOf = (game: GameListItem) => latest?.get(String(game.id));
    const releaseOf = (game: GameListItem) => latestOf(game)?.release ?? '';
    const released = (game: GameListItem) =>
        releaseOf(game) ? `Vydána ${formatDate(releaseOf(game))}` : null;

    const outdated = all.filter(
        (game) => statuses.get(String(game.id)) === 'outdated',
    );
    const notInstalled = all.filter(
        (game) => game.patch && !statuses.has(String(game.id)),
    );
    const ownedIds = new Set(owned?.map((game) => game.id));
    const available = notInstalled.filter((game) => ownedIds.has(game.id));
    const newest = notInstalled
        .filter((game) => !ownedIds.has(game.id) && releaseOf(game))
        .sort((a, b) => releaseOf(b).localeCompare(releaseOf(a)))
        .slice(0, NEWEST_COUNT);

    if (!outdated.length && !available.length && !newest.length) {
        return (
            <main className="flex flex-1 items-center justify-center">
                <EmptyState className="text-lg">Vyberte hru ze seznamu</EmptyState>
            </main>
        );
    }

    return (
        <main className="min-w-0 flex-1 space-y-8 overflow-y-auto p-6">
            <Section
                title="Aktualizace češtin"
                games={outdated}
                detail={(game) =>
                    `Máte ${getInstalledPatch(String(game.id))?.version}, nová je ${latestOf(game)?.version}`
                }
                onSelect={onSelect}
            />
            <Section
                title="Máte v počítači"
                games={available}
                detail={(game) =>
                    game.hotovo === 100
                        ? 'Čeština je připravená k instalaci'
                        : `Přeloženo ${game.hotovo} %`
                }
                onSelect={onSelect}
            />
            <Section
                title="Naposledy vydané češtiny"
                games={newest}
                detail={released}
                onSelect={onSelect}
            />
        </main>
    );
}
