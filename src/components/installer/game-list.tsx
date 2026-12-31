import {
    Button,
    Chip,
    Dropdown,
    EmptyState,
    Header,
    Label,
    ListBox,
    SearchField,
    Skeleton,
} from '@heroui/react';
import { House, ListFilter, ServerOff, WifiOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { EarlyAccessChip } from '@/components/installer/early-access-chip';
import type { InstalledStatus } from '@/hooks/use-installed-patches';
import { useOnline } from '@/hooks/use-online';
import { useServerDown } from '@/hooks/use-server-down';
import type { GameListItem } from '@/lib/api';
import { isEarlyAccess } from '@/lib/api';
import { gameIcon } from '@/lib/steam';
import { cn, simplify } from '@/lib/utils';

type Filter = 'patch' | 'complete' | 'installed';

const FILTERS: { id: Filter; label: string }[] = [
    { id: 'patch', label: 'Ke stažení' },
    { id: 'complete', label: 'Kompletní překlady' },
    { id: 'installed', label: 'Nainstalované' },
];

const WIDTH_KEY = 'nav-width';
const MIN_WIDTH = 360;

function updatesLabel(count: number): string {
    return `${count} ${count < 5 ? 'aktualizace' : 'aktualizací'}`;
}

function GameItem({
    game,
    status,
}: {
    game: GameListItem;
    status: InstalledStatus | undefined;
}) {
    const isComplete = game.hotovo === 100;
    const early = isEarlyAccess(game);

    return (
        <ListBox.Item
            id={String(game.id)}
            textValue={game.hra}
            className="w-full gap-3 rounded-2xl px-2 py-2 data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent-soft-foreground"
        >
            <img
                src={gameIcon(game.icon)}
                alt=""
                loading="lazy"
                className="h-12 w-32 shrink-0 rounded-lg object-cover max-lg:hidden"
            />
            <div className="min-w-0 space-y-1">
                <p className="truncate font-medium">{game.hra}</p>
                {(status || early || !isComplete) && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        {status && (
                            <Chip
                                size="sm"
                                variant="soft"
                                color={
                                    status === 'outdated' ? 'warning' : 'success'
                                }
                            >
                                {status === 'outdated'
                                    ? 'Aktualizace'
                                    : 'Nainstalováno'}
                            </Chip>
                        )}
                        {early && <EarlyAccessChip />}
                        {!isComplete && `Přeloženo ${game.hotovo} %`}
                    </div>
                )}
            </div>
        </ListBox.Item>
    );
}

function savedWidth(): number | null {
    const width = parseInt(localStorage.getItem(WIDTH_KEY) ?? '', 10);

    return Number.isNaN(width) ? null : width;
}

export function GameList({
    games,
    statuses,
    selectedId,
    onSelect,
    onHome,
}: {
    games: GameListItem[] | null;
    statuses: Map<string, InstalledStatus>;
    selectedId: string | null;
    onSelect: (id: string) => void;
    onHome: () => void;
}) {
    const [filter, setFilter] = useState<Set<Filter>>(new Set());
    const [query, setQuery] = useState('');
    const [width, setWidth] = useState<number | null>(savedWidth);
    const navRef = useRef<HTMLElement>(null);

    const online = useOnline();
    const serverDown = useServerDown();

    useEffect(() => {
        const focusSearch = (e: KeyboardEvent) => {
            if (
                e.ctrlKey &&
                !e.altKey &&
                !e.shiftKey &&
                e.key.toLowerCase() === 'f' &&
                !document.querySelector('[role="dialog"]')
            ) {
                const input = navRef.current?.querySelector('input');
                input?.focus();
                input?.select();
            }
        };

        document.addEventListener('keydown', focusSearch);

        return () => document.removeEventListener('keydown', focusSearch);
    }, []);

    useEffect(() => {
        if (selectedId) {
            navRef.current
                ?.querySelector(`[data-key="${CSS.escape(selectedId)}"]`)
                ?.scrollIntoView({ block: 'nearest' });
        }
    }, [selectedId, games]);

    const startResize = (event: ReactPointerEvent) => {
        const startX = event.clientX;
        const startWidth = navRef.current?.offsetWidth ?? 0;
        let newWidth = startWidth;

        const move = (e: PointerEvent) => {
            newWidth = Math.min(
                Math.max(startWidth + e.clientX - startX, MIN_WIDTH),
                window.innerWidth * 0.6,
            );
            setWidth(newWidth);
        };
        const stop = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', stop);
            document.body.style.cursor = '';
            localStorage.setItem(WIDTH_KEY, `${Math.round(newWidth)}px`);
        };

        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', stop);
        document.body.style.cursor = 'col-resize';
    };

    const q = simplify(query);
    const shown = (games ?? []).filter(
        (game) =>
            (!filter.has('patch') || game.patch) &&
            (!filter.has('complete') || game.hotovo === 100) &&
            (!filter.has('installed') || statuses.has(String(game.id))) &&
            (!q || simplify(game.hra).includes(q)),
    );
    const isOutdated = (game: GameListItem) =>
        statuses.get(String(game.id)) === 'outdated';
    const mine = shown
        .filter((game) => statuses.has(String(game.id)))
        .sort((a, b) => Number(isOutdated(b)) - Number(isOutdated(a)));
    const notMine = shown.filter((game) => !statuses.has(String(game.id)));
    const early = notMine.filter(isEarlyAccess);
    const others = notMine.filter((game) => !isEarlyAccess(game));
    const updates = mine.filter(isOutdated).length;

    const removeFilter = (id: Filter) =>
        setFilter((current) => new Set([...current].filter((f) => f !== id)));

    return (
        <nav
            ref={navRef}
            style={width ? { width } : undefined}
            className="relative flex w-[30%] min-w-[360px] shrink-0 flex-col gap-3 border-r border-separator bg-surface-secondary pt-4"
        >
            <div className="flex gap-2 px-4">
                <Button
                    isIconOnly
                    variant="secondary"
                    aria-label="Úvod"
                    aria-current={selectedId === null ? 'page' : undefined}
                    className={cn(
                        'shrink-0',
                        selectedId === null &&
                            'bg-accent-soft text-accent-soft-foreground',
                    )}
                    onPress={onHome}
                >
                    <House className="size-4" />
                </Button>
                <SearchField
                    aria-label="Hledat hru"
                    value={query}
                    onChange={setQuery}
                    className="min-w-0 flex-1"
                >
                    <SearchField.Group>
                        <SearchField.SearchIcon />
                        <SearchField.Input placeholder="Hledat hru" />
                        <SearchField.ClearButton />
                    </SearchField.Group>
                </SearchField>

                <Dropdown>
                    <Button
                        isIconOnly
                        variant="secondary"
                        aria-label="Filtry"
                        className="relative shrink-0"
                    >
                        <ListFilter className="size-4" />
                        {filter.size > 0 && (
                            <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground">
                                {filter.size}
                            </span>
                        )}
                    </Button>
                    <Dropdown.Popover placement="bottom end" className="min-w-60">
                        <Dropdown.Menu
                            aria-label="Filtry"
                            selectionMode="multiple"
                            selectedKeys={filter}
                            onSelectionChange={(keys) =>
                                setFilter(
                                    keys === 'all'
                                        ? new Set(FILTERS.map((f) => f.id))
                                        : (new Set(keys) as Set<Filter>),
                                )
                            }
                        >
                            <Dropdown.Section>
                                <Header>Filtry</Header>
                                {FILTERS.map((f) => (
                                    <Dropdown.Item
                                        key={f.id}
                                        id={f.id}
                                        textValue={f.label}
                                    >
                                        <Dropdown.ItemIndicator />
                                        <Label>{f.label}</Label>
                                    </Dropdown.Item>
                                ))}
                            </Dropdown.Section>
                        </Dropdown.Menu>
                    </Dropdown.Popover>
                </Dropdown>
            </div>

            {filter.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-4">
                    {FILTERS.filter((f) => filter.has(f.id)).map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            aria-label={`Zrušit filtr ${f.label}`}
                            onClick={() => removeFilter(f.id)}
                            className="flex items-center gap-1.5 rounded-full bg-accent-soft py-1 pr-2 pl-3 text-xs font-medium text-accent-soft-foreground transition-opacity hover:opacity-80"
                        >
                            {f.label}
                            <X className="size-3.5" />
                        </button>
                    ))}
                    {filter.size > 1 && (
                        <button
                            type="button"
                            onClick={() => setFilter(new Set())}
                            className="px-1 py-1 text-xs text-muted underline-offset-2 hover:underline"
                        >
                            Zrušit vše
                        </button>
                    )}
                </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
                {games === null && online && serverDown ? (
                    <EmptyState className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                        <ServerOff className="size-8 text-muted" />
                        Seznam her se načte, až bude server dostupný.
                    </EmptyState>
                ) : games === null && !online ? (
                    <EmptyState className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                        <WifiOff className="size-8 text-muted" />
                        Seznam her se načte po připojení k internetu.
                    </EmptyState>
                ) : games === null ? (
                    <div className="space-y-2 px-2">
                        {Array.from({ length: 6 }, (_, i) => (
                            <Skeleton key={i} className="h-16 rounded-2xl" />
                        ))}
                    </div>
                ) : (
                    <ListBox
                        aria-label="Hry"
                        selectionMode="single"
                        disallowEmptySelection
                        selectedKeys={selectedId ? [selectedId] : []}
                        onSelectionChange={(keys) => {
                            const [key] = keys === 'all' ? [] : [...keys];

                            if (key !== undefined) {
                                onSelect(String(key));
                            }
                        }}
                        renderEmptyState={() => (
                            <EmptyState>
                                Zadanému hledání nebo filtru neodpovídá žádná
                                hra.
                            </EmptyState>
                        )}
                    >
                        {mine.length > 0 && (
                            <ListBox.Section>
                                <Header className="flex items-center justify-between gap-2">
                                    Nainstalované češtiny
                                    {updates > 0 && (
                                        <span className="text-warning">
                                            {updatesLabel(updates)}
                                        </span>
                                    )}
                                </Header>
                                {mine.map((game) => (
                                    <GameItem
                                        key={String(game.id)}
                                        game={game}
                                        status={statuses.get(String(game.id))}
                                    />
                                ))}
                            </ListBox.Section>
                        )}
                        {early.length > 0 && (
                            <ListBox.Section>
                                <Header>Předběžný přístup</Header>
                                {early.map((game) => (
                                    <GameItem
                                        key={String(game.id)}
                                        game={game}
                                        status={undefined}
                                    />
                                ))}
                            </ListBox.Section>
                        )}
                        {others.length > 0 && (
                            <ListBox.Section aria-label="Ostatní hry">
                                {(mine.length > 0 || early.length > 0) && (
                                    <Header>Ostatní hry</Header>
                                )}
                                {others.map((game) => (
                                    <GameItem
                                        key={String(game.id)}
                                        game={game}
                                        status={undefined}
                                    />
                                ))}
                            </ListBox.Section>
                        )}
                    </ListBox>
                )}
            </div>

            <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Změnit šířku seznamu"
                onPointerDown={startResize}
                className="absolute inset-y-0 -right-0.5 w-1.5 cursor-col-resize transition-colors hover:bg-accent active:bg-accent"
            />
        </nav>
    );
}
