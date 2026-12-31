import { Alert, Button, Card, Dropdown, EmptyState, Label, Spinner } from '@heroui/react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { platform } from '@tauri-apps/plugin-os';
import {
    Ban,
    Bug,
    Download,
    Ellipsis,
    Play,
    RefreshCw,
    ServerOff,
    ShoppingCart,
    Trash2,
    WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { SiSteam } from 'react-icons/si';
import { EarlyAccessChip } from '@/components/installer/early-access-chip';
import { InstallDialog } from '@/components/installer/install-dialog';
import { useShowMessage } from '@/components/installer/message-dialog';
import { GameMessage } from '@/components/installer/server-message';
import { UninstallDialog } from '@/components/installer/uninstall-dialog';
import { PEGI_ICONS } from '@/components/pegi-icons';
import { SectionTitle } from '@/components/site/page-header';
import { ProgressRing } from '@/components/site/progress-ring';
import { RichText } from '@/components/site/rich-text';
import { useAuthVersion } from '@/hooks/use-auth';
import { useGame } from '@/hooks/use-game';
import { useOnline } from '@/hooks/use-online';
import { useServerDown } from '@/hooks/use-server-down';
import { REPORT_URL, STRINGS } from '@/lib/config';
import { formatDateTime } from '@/lib/format';
import { findExe } from '@/lib/game-files';
import { STORE_NAMES } from '@/lib/game-path';
import type { ServerMessage } from '@/lib/messages';
import { isSteamLink, openStoreLink, steamAppId } from '@/lib/steam';

function newLinesToParagraphs(text: string): string {
    return `<p>${text.replaceAll('\n', '</p><p>')}</p>`;
}

export function GameView({
    gameId,
    messages,
    onDismissMessage,
}: {
    gameId: string | null;
    messages: ServerMessage[];
    onDismissMessage: (id: string) => void;
}) {
    const showMessage = useShowMessage();
    const state = useGame(gameId, (body) => showMessage({ body }));
    const [installOpen, setInstallOpen] = useState(false);
    const [uninstallOpen, setUninstallOpen] = useState(false);
    const online = useOnline();
    const serverDown = useServerDown();
    const { game, folder, loading, needsReload, reload } = state;
    const dialogOpen = installOpen || uninstallOpen;
    const authVersion = useAuthVersion();
    const [loadedAuthVersion, setLoadedAuthVersion] = useState(authVersion);

    // refetch on login/logout
    useEffect(() => {
        if (authVersion !== loadedAuthVersion && !dialogOpen) {
            setLoadedAuthVersion(authVersion);
            reload();
        }
    }, [authVersion, loadedAuthVersion, dialogOpen]);

    useEffect(() => {
        if (online && !serverDown && needsReload && !dialogOpen) {
            reload();
        }
    }, [online, serverDown, needsReload, dialogOpen]);

    if (!gameId || state.notFound || (!game && !loading)) {
        return (
            <main className="flex flex-1 items-center justify-center">
                <EmptyState className="flex flex-col items-center gap-3 text-lg">
                    {state.loadFailed &&
                        needsReload &&
                        (online ? (
                            <ServerOff className="size-10 text-muted" />
                        ) : (
                            <WifiOff className="size-10 text-muted" />
                        ))}
                    {state.notFound
                        ? 'Hra nebyla nalezena'
                        : !gameId || !state.loadFailed
                          ? 'Vyberte hru'
                          : needsReload
                            ? online
                                ? 'Hra se načte, až bude server dostupný'
                                : 'Hra se načte po připojení k internetu'
                            : 'Hru se nepodařilo načíst'}
                </EmptyState>
            </main>
        );
    }

    const patches = game?.patches ?? [];
    const installed = patches[folder.installedPatch];
    const newest = patches[folder.usablePatches[0]];
    const isPatched = folder.gameVersion === 'patched';
    const checking = state.pathLoading && !installOpen;
    const playIsMain =
        state.isInstalled && (checking || (isPatched && !state.isUpdateAvailable));
    const PegiIcon = game ? PEGI_ICONS[String(game.pegi)] : undefined;

    const openInstall = async () => {
        if (isPatched && folder.patchOffset !== 0 && newest) {
            state.selectPatch(folder.usablePatches[0]);
        }

        try {
            await state.checkFolder();
            setInstallOpen(true);
        } catch (e) {
            showMessage({
                body: `Došlo k neznámé chybě. Zkuste to prosím znovu, případně nás kontaktujte. Detail chyby: ${e instanceof Error ? e.message : e}`,
            });
        }
    };

    const openGame = async () => {
        const isWindows = platform() === 'windows';

        if (!isWindows && state.store && state.store !== 'steam') {
            showMessage({
                body: `Spusťte hru z launcheru ${STORE_NAMES[state.store]}.`,
            });

            return;
        }

        const appId = state.steamId ?? steamAppId(game?.steam ?? '');
        const target =
            !isWindows && appId
                ? `steam://rungameid/${appId}`
                : game && (await findExe(state.gamePath, game, folder.patchOffset));

        if (!target) {
            showMessage({ body: 'Hru nelze spustit - ve složce není její exe.' });

            return;
        }

        await openUrl(target).catch((e) =>
            showMessage({ body: `Hru nelze spustit - ${e}` }),
        );
    };

    const openReport = () => openUrl(`${REPORT_URL}?hra=${gameId}`);

    const openStore = () =>
        game &&
        openStoreLink(game.steam).catch((e) =>
            showMessage({ body: `${STRINGS.steam_open_error} - ${e}` }),
        );

    return (
        <main className="relative min-w-0 flex-1 overflow-y-auto">
            {loading && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-background/80 backdrop-blur-sm">
                    <Spinner size="xl" />
                    <p className="max-w-md truncate px-4 text-sm text-muted">
                        {state.loadingText}
                    </p>
                </div>
            )}

            {game && (
                <>
                    <div className="relative isolate h-64">
                        {state.heroUrl ? (
                            <img
                                src={state.heroUrl}
                                alt=""
                                className="absolute inset-0 -z-10 size-full object-cover"
                            />
                        ) : (
                            <div className="absolute inset-0 -z-10 bg-[linear-gradient(135deg,var(--color-brand-blue),var(--color-brand-red))]" />
                        )}
                        <div className="absolute inset-0 -z-10 bg-linear-to-t from-background via-black/40 to-black/10" />
                        <div className="flex h-full flex-col items-start justify-end gap-2 px-8 pb-6">
                            {(game.published === false ||
                                patches[0]?.public === false) && (
                                <EarlyAccessChip className="shadow-lg" />
                            )}
                            <h1 className="text-3xl font-bold tracking-tight text-white drop-shadow-lg sm:text-4xl">
                                {game.hra}
                            </h1>
                        </div>
                    </div>

                    <div className="space-y-8 px-8 pt-2 pb-12">
                        <div className="flex flex-wrap gap-2">
                            {state.isUpdateAvailable && !checking ? (
                                <Button size="lg" isDisabled={!online} onPress={openInstall}>
                                    <RefreshCw className="size-5" />
                                    Aktualizovat
                                </Button>
                            ) : playIsMain ? (
                                <Button
                                    size="lg"
                                    className="bg-success text-success-foreground"
                                    onPress={openGame}
                                >
                                    <Play className="size-5" />
                                    Spustit hru
                                </Button>
                            ) : checking ? null : patches.length ? (
                                <Button
                                    size="lg"
                                    className="bg-success text-success-foreground"
                                    isDisabled={!online}
                                    onPress={openInstall}
                                >
                                    <Download className="size-5" />
                                    Nainstalovat
                                </Button>
                            ) : (
                                <Button size="lg" variant="secondary" isDisabled>
                                    <Ban className="size-5" />
                                    Čeština není dostupná
                                </Button>
                            )}

                            {checking && !playIsMain && (
                                <Button size="lg" variant="secondary" isDisabled>
                                    <Spinner size="sm" color="current" />
                                    Kontroluji soubory
                                </Button>
                            )}

                            {playIsMain ? (
                                <Button size="lg" variant="secondary" onPress={openReport}>
                                    <Bug className="size-5" />
                                    Nahlásit chybu
                                </Button>
                            ) : state.isInstalled ? (
                                <Button size="lg" variant="secondary" onPress={openGame}>
                                    <Play className="size-5" />
                                    Spustit hru
                                </Button>
                            ) : (
                                game.steam && (
                                    <Button size="lg" variant="secondary" onPress={openStore}>
                                        {isSteamLink(game.steam) ? (
                                            <SiSteam className="size-5" />
                                        ) : (
                                            <ShoppingCart className="size-5" />
                                        )}
                                        {isSteamLink(game.steam) ? 'Steam' : 'Obchod'}
                                    </Button>
                                )
                            )}

                            {(isPatched || playIsMain) && (
                                <Dropdown>
                                    <Button
                                        isIconOnly
                                        size="lg"
                                        variant="secondary"
                                        aria-label="Další možnosti"
                                    >
                                        <Ellipsis className="size-5" />
                                    </Button>
                                    <Dropdown.Popover placement="bottom end" className="min-w-60">
                                        <Dropdown.Menu
                                            aria-label="Další možnosti"
                                            onAction={(key) => {
                                                if (key === 'reinstall') {
                                                    openInstall();
                                                } else if (key === 'report') {
                                                    openReport();
                                                } else if (key === 'uninstall') {
                                                    setUninstallOpen(true);
                                                }
                                            }}
                                        >
                                            {state.isUpdateAvailable && !checking ? (
                                                <Dropdown.Item id="report" textValue="Nahlásit chybu">
                                                    <Bug className="size-4 text-muted" />
                                                    <Label>Nahlásit chybu</Label>
                                                </Dropdown.Item>
                                            ) : (
                                                <Dropdown.Item
                                                    id="reinstall"
                                                    textValue="Přeinstalovat"
                                                    isDisabled={!online || checking}
                                                >
                                                    <RefreshCw className="size-4 text-muted" />
                                                    <Label>Přeinstalovat</Label>
                                                </Dropdown.Item>
                                            )}
                                            <Dropdown.Item
                                                id="uninstall"
                                                textValue="Odinstalovat češtinu"
                                                variant="danger"
                                                isDisabled={checking}
                                            >
                                                <Trash2 className="size-4" />
                                                <Label>Odinstalovat češtinu</Label>
                                            </Dropdown.Item>
                                        </Dropdown.Menu>
                                    </Dropdown.Popover>
                                </Dropdown>
                            )}

                            {checking && playIsMain && (
                                <span className="flex items-center gap-2 px-2 text-sm text-muted">
                                    <Spinner size="sm" color="current" />
                                    Kontroluji soubory
                                </span>
                            )}
                        </div>

                        {messages.map((message) => (
                            <GameMessage
                                key={message.id}
                                message={message}
                                onDismiss={onDismissMessage}
                            />
                        ))}

                        {isPatched && installed && (
                            <Alert status={state.isUpdateAvailable ? 'warning' : 'accent'}>
                                <Alert.Indicator />
                                <Alert.Content>
                                    {state.isUpdateAvailable && newest ? (
                                        <>
                                            <Alert.Title>
                                                {newest.public === false
                                                    ? `Je dostupná předběžná verze češtiny ${newest.version}`
                                                    : `Byla vydána nová verze češtiny ${newest.version}`}
                                            </Alert.Title>
                                            <Alert.Description>
                                                Vydána {formatDateTime(newest.release)}. Vy máte
                                                nainstalovanou verzi {installed.version}.
                                            </Alert.Description>
                                        </>
                                    ) : (
                                        <>
                                            <Alert.Title>
                                                Máte nainstalovanou češtinu {installed.version}
                                            </Alert.Title>
                                            <Alert.Description>
                                                Vydána {formatDateTime(installed.release)}.
                                            </Alert.Description>
                                        </>
                                    )}
                                </Alert.Content>
                            </Alert>
                        )}

                        {game.procenta.length > 0 && (
                            <section className="space-y-4">
                                <SectionTitle>Stav překladu</SectionTitle>
                                {game.procenta.map((group, groupIndex) => (
                                    <div key={groupIndex} className="space-y-4">
                                        {group.title && (
                                            <h3 className="font-semibold">{group.title}</h3>
                                        )}
                                        <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 xl:grid-cols-4">
                                            {group.procenta.map((item, index) => (
                                                <div
                                                    key={`${gameId}-${index}`}
                                                    className="flex flex-col items-center gap-2 text-center"
                                                >
                                                    <ProgressRing
                                                        animated
                                                        percent={item.procenta}
                                                        label={item.nazev}
                                                    />
                                                    <p className="text-sm leading-snug font-medium">
                                                        {item.nazev}
                                                    </p>
                                                    {item.info && (
                                                        <p className="text-xs text-muted">
                                                            {item.info}
                                                        </p>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </section>
                        )}

                        {game.popup && (
                            <section className="space-y-4">
                                <SectionTitle>Překladatelé</SectionTitle>
                                <Card>
                                    <Card.Content>
                                        <RichText
                                            html={newLinesToParagraphs(game.popup)}
                                            className="text-sm [&>*+*]:mt-1"
                                        />
                                    </Card.Content>
                                </Card>
                            </section>
                        )}

                        {game.pegi && (
                            <Card className="flex-row items-center gap-5">
                                {PegiIcon && <PegiIcon className="h-20 w-auto shrink-0" />}
                                <div className="space-y-1 text-sm">
                                    <p>Upozorňujeme, že tato hra má jisté věkové omezení.</p>
                                    <p className="text-muted">
                                        Instalací překladu souhlasíte, že vám bylo {game.pegi}{' '}
                                        let a více.
                                    </p>
                                    {game.pegi_info && (
                                        <RichText
                                            html={game.pegi_info}
                                            className="flex flex-wrap gap-x-3 text-xs font-semibold tracking-wide text-muted uppercase [&>*+*]:mt-0"
                                        />
                                    )}
                                </div>
                            </Card>
                        )}
                    </div>

                    <InstallDialog
                        state={state}
                        isOpen={installOpen}
                        onClose={() => setInstallOpen(false)}
                        onPlay={openGame}
                        showMessage={showMessage}
                    />
                    <UninstallDialog
                        state={state}
                        isOpen={uninstallOpen}
                        onClose={() => setUninstallOpen(false)}
                    />
                </>
            )}
        </main>
    );
}
