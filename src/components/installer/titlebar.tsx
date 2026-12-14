import { Dropdown, Header, Label, Separator } from '@heroui/react';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { message } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { platform } from '@tauri-apps/plugin-os';
import {
    ChevronRight,
    CircleArrowDown,
    ExternalLink,
    History,
    MessageSquareWarning,
    Minus,
    Monitor,
    Moon,
    Server,
    Settings,
    Square,
    Sun,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { SiGithub } from 'react-icons/si';
import logo from '@/assets/logo.png';
import { AppUpdateDialog } from '@/components/installer/app-update-dialog';
import { useShowMessage } from '@/components/installer/message-dialog';
import { useBusy } from '@/hooks/use-busy';
import { api, ApiError } from '@/lib/api';
import {
    API_ENDPOINT,
    API_MODE_KEY,
    CONTACT_URL,
    IS_PROD,
} from '@/lib/config';
import { formatDateTime } from '@/lib/format';
import { getInstalledPatches } from '@/lib/installed-patches';
import { getTheme, setTheme } from '@/lib/theme';
import type { Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';

const appWindow = getCurrentWebviewWindow();

const UPDATE_PROMPTED_KEY = 'update-prompted';

function versionChannel(): string | null {
    if (API_ENDPOINT.startsWith('https://beta')) {
        return 'beta';
    }

    if (!IS_PROD) {
        return 'dev';
    }

    return null;
}

function isNewer(a: string, b: string): boolean {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);

    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] ?? 0) !== (pb[i] ?? 0)) {
            return (pa[i] ?? 0) > (pb[i] ?? 0);
        }
    }

    return false;
}

function TitlebarButton({
    label,
    onPress,
    children,
    className,
    isDisabled,
}: {
    label: string;
    onPress: () => void;
    isDisabled?: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            disabled={isDisabled}
            onClick={onPress}
            className={cn(
                'inline-flex h-full w-11 items-center justify-center text-foreground/80 transition-colors hover:bg-default hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
                className,
            )}
        >
            {children}
        </button>
    );
}

type UpdateRow = { id: string; gameId?: string; text: string };

function UpdateRows({
    rows,
    onOpen,
    muted,
}: {
    rows: UpdateRow[];
    onOpen: (gameId: string) => void;
    muted?: boolean;
}) {
    return (
        <ul className="-mx-3">
            {rows.map((row) => (
                <li key={row.id}>
                    {row.gameId ? (
                        <button
                            type="button"
                            onClick={() => onOpen(row.gameId!)}
                            className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-default hover:text-foreground',
                                muted && 'text-muted',
                            )}
                        >
                            {row.text}
                            <ChevronRight className="size-4 shrink-0" />
                        </button>
                    ) : (
                        <p className="px-3 py-2 text-muted">{row.text}</p>
                    )}
                </li>
            ))}
        </ul>
    );
}

export function Titlebar({
    onSelectGame,
}: {
    onSelectGame: (id: string) => void;
}) {
    const showMessage = useShowMessage();
    const [version, setVersion] = useState('');
    const [update, setUpdate] = useState<{ version: string; link: string } | null>(
        null,
    );
    const [updateOpen, setUpdateOpen] = useState(false);
    const busy = useBusy();
    const [menuOpen, setMenuOpen] = useState(false);
    const [theme, setThemeState] = useState<Theme>(getTheme);
    const usingProdApi = localStorage.getItem(API_MODE_KEY) === 'prod';
    const channel = versionChannel();

    useEffect(() => {
        let ignore = false;

        (async () => {
            const current = await getVersion();
            setVersion(current);

            try {
                const remote = await api.appVersion();
                const link = remote.links?.[platform()] ?? remote.link;

                if (!ignore && isNewer(remote.version, current)) {
                    setUpdate({ version: remote.version, link });
                }
            } catch (e) {
                console.error('Chyba při kontrole aktualizací:', e);
            }
        })();

        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        if (
            !update ||
            busy ||
            localStorage.getItem(UPDATE_PROMPTED_KEY) === update.version
        ) {
            return;
        }

        localStorage.setItem(UPDATE_PROMPTED_KEY, update.version);
        setUpdateOpen(true);
    }, [update]);

    const checkTranslationUpdates = async () => {
        const local = getInstalledPatches();

        if (!local.length) {
            showMessage({
                title: 'Kontrola aktualizací češtin',
                body: <p>Zatím nebyly nainstalovány žádné češtiny.</p>,
            });

            return;
        }

        let server;

        try {
            server = await api.latestVersions();
        } catch (e) {
            await message(
                e instanceof ApiError
                    ? e.message
                    : 'Nepovedlo se získat data, zkuste to později.',
                { title: 'Chyba', kind: 'error' },
            );

            return;
        }

        const current: UpdateRow[] = [];
        const outdated: UpdateRow[] = [];

        for (const patch of local) {
            const id = String(patch.game);
            const latest = server.patches.find((p) => p.game_id === Number(id));

            if (!latest) {
                outdated.push({ id, text: `Hra s ID ${id} není na serveru dostupná` });
            } else if (latest.version === patch.version) {
                current.push({
                    id,
                    gameId: id,
                    text: `${latest.name || id} - verze ${patch.version} z ${formatDateTime(latest.release)}`,
                });
            } else {
                outdated.push({
                    id,
                    gameId: id,
                    text: `${latest.name || id} - máte verzi ${patch.version}, aktuální je ${latest.version}`,
                });
            }
        }

        const open = (gameId: string) => {
            onSelectGame(gameId);
            showMessage(null);
        };

        showMessage({
            title: 'Kontrola aktualizací češtin',
            body: (
                <>
                    {outdated.length > 0 ? (
                        <>
                            <h3 className="font-semibold">Je dostupná nová verze češtin</h3>
                            <UpdateRows rows={outdated} onOpen={open} />
                        </>
                    ) : (
                        <p>Všechny hry mají nejnovější češtinu.</p>
                    )}
                    {current.length > 0 && (
                        <>
                            <h3 className="pt-2 font-semibold">Aktuální verze</h3>
                            <UpdateRows rows={current} onOpen={open} muted />
                        </>
                    )}
                </>
            ),
        });
    };

    const toggleApi = (prod: boolean) => {
        localStorage.setItem(API_MODE_KEY, prod ? 'prod' : 'beta');
        location.reload();
    };

    return (
        // Above modal backdrops; the top-layer parts stay usable while a
        // dialog is open.
        <header className="relative z-[calc(var(--z-index-overlay)+1)] flex h-10 shrink-0 items-center border-b border-separator bg-surface">
            <div
                data-tauri-drag-region
                data-react-aria-top-layer
                onPointerDown={() => setMenuOpen(false)}
                className="flex h-full flex-1 items-center gap-3 pl-3"
            >
                <img src={logo} alt="" className="pointer-events-none size-5" />
                <h1
                    data-tauri-drag-region
                    className="text-sm font-semibold whitespace-nowrap"
                >
                    Spykertym Installer
                    <span className="ml-1.5 text-xs font-normal text-muted">
                        {version}
                        {channel && `-${channel}`}
                    </span>
                </h1>
            </div>

            <div
                data-react-aria-top-layer
                // react-aria ignores clicks in the top layer, so the trigger
                // would only ever open the menu: toggle it here instead.
                onPointerDownCapture={(e) => {
                    const target = e.target as Element;

                    // The menu is a portal: its events bubble here too.
                    if (!e.currentTarget.contains(target)) {
                        return;
                    }

                    if (target.closest('[data-slot="dropdown-trigger"]')) {
                        e.stopPropagation();
                        setMenuOpen((open) => !open);
                    } else {
                        setMenuOpen(false);
                    }
                }}
                className="flex h-full items-center"
            >
                {update && (
                    <TitlebarButton
                        label={`Aktualizovat na ${update.version}`}
                        isDisabled={busy}
                        onPress={() => setUpdateOpen(true)}
                        className="text-success hover:text-success"
                    >
                        <CircleArrowDown className="size-5" />
                    </TitlebarButton>
                )}
                <Dropdown isOpen={menuOpen} onOpenChange={setMenuOpen}>
                    <Dropdown.Trigger
                        aria-label="Nastavení"
                        className="inline-flex h-full w-11 items-center justify-center text-foreground/80 transition-colors hover:bg-default hover:text-foreground"
                    >
                        <Settings className="size-4" />
                    </Dropdown.Trigger>
                    <Dropdown.Popover placement="bottom end" className="min-w-60">
                        <Dropdown.Menu
                            aria-label="Nastavení"
                            onAction={(key) => {
                                if (key === 'updates') {
                                    checkTranslationUpdates();
                                } else if (key === 'feedback') {
                                    openUrl(CONTACT_URL);
                                } else if (key === 'github') {
                                    openUrl('https://github.com/Jarda-H/spykertym-installer/');
                                } else if (key === 'privacy') {
                                    openUrl('https://spykertym.cz/zasady-ochrany-osobnich-udaju');
                                } else if (key === 'api') {
                                    toggleApi(!usingProdApi);
                                }
                            }}
                        >
                            <Dropdown.Item id="updates" textValue="Aktualizace češtin">
                                <History className="size-4 text-muted" />
                                <Label>Aktualizace češtin</Label>
                            </Dropdown.Item>
                            <Dropdown.Item id="feedback" textValue="Zpětná vazba">
                                <MessageSquareWarning className="size-4 text-muted" />
                                <Label>Zpětná vazba</Label>
                            </Dropdown.Item>
                            <Dropdown.Item id="github" textValue="GitHub">
                                <SiGithub className="size-4 text-muted" />
                                <Label>Installer na GitHubu</Label>
                            </Dropdown.Item>
                            <Separator />
                            <Dropdown.Section
                                selectionMode="single"
                                disallowEmptySelection
                                selectedKeys={[theme]}
                                onSelectionChange={(keys) => {
                                    const [key] = keys === 'all' ? [] : [...keys];

                                    if (key !== undefined) {
                                        setTheme(key as Theme);
                                        setThemeState(key as Theme);
                                    }
                                }}
                            >
                                <Header>Vzhled</Header>
                                <Dropdown.Item id="light" textValue="Světlý">
                                    <Sun className="size-4 text-muted" />
                                    <Label>Světlý</Label>
                                    <Dropdown.ItemIndicator />
                                </Dropdown.Item>
                                <Dropdown.Item id="dark" textValue="Tmavý">
                                    <Moon className="size-4 text-muted" />
                                    <Label>Tmavý</Label>
                                    <Dropdown.ItemIndicator />
                                </Dropdown.Item>
                                <Dropdown.Item id="system" textValue="Podle zařízení">
                                    <Monitor className="size-4 text-muted" />
                                    <Label>Podle zařízení</Label>
                                    <Dropdown.ItemIndicator />
                                </Dropdown.Item>
                            </Dropdown.Section>
                            <Separator />
                            <Dropdown.Item id="privacy" textValue="Ochrana osobních údajů">
                                <ExternalLink className="size-4 text-muted" />
                                <Label>Ochrana osobních údajů</Label>
                            </Dropdown.Item>
                            {!IS_PROD && (
                                <Dropdown.Item id="api" textValue="Přepnout API">
                                    <Server className="size-4 text-muted" />
                                    <Label>
                                        API: {usingProdApi ? 'prod' : 'local'}
                                    </Label>
                                </Dropdown.Item>
                            )}
                        </Dropdown.Menu>
                    </Dropdown.Popover>
                </Dropdown>
            </div>
            <div
                data-react-aria-top-layer
                onPointerDown={() => setMenuOpen(false)}
                className="flex h-full items-center"
            >
                <TitlebarButton label="Minimalizovat" onPress={() => appWindow.minimize()}>
                    <Minus className="size-4" />
                </TitlebarButton>
                <TitlebarButton
                    label="Maximalizovat"
                    onPress={() => appWindow.toggleMaximize()}
                >
                    <Square className="size-3.5" />
                </TitlebarButton>
                <TitlebarButton
                    label="Zavřít"
                    onPress={() => appWindow.close()}
                    className="hover:bg-danger hover:text-danger-foreground"
                >
                    <X className="size-4" />
                </TitlebarButton>
            </div>
            {update && (
                <AppUpdateDialog
                    version={version}
                    update={update}
                    isOpen={updateOpen}
                    onClose={() => setUpdateOpen(false)}
                />
            )}
        </header>
    );
}
