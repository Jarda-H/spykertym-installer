import {
    Alert,
    Button,
    Chip,
    Input,
    Label,
    ListBox,
    Modal,
    Select,
    Spinner,
    TextField,
} from '@heroui/react';
import { desktopDir } from '@tauri-apps/api/path';
import { open as openFolderDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
    Check,
    CircleCheck,
    Copy,
    Download,
    FolderCheck,
    FolderOpen,
    History,
    Languages,
    Play,
    RotateCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DialogSuccess } from '@/components/installer/dialog-success';
import { EarlyAccessChip } from '@/components/installer/early-access-chip';
import { InstallLogDetails, nodeText } from '@/components/installer/install-log';
import { InstallProgress } from '@/components/installer/install-progress';
import type { Message } from '@/components/installer/message-dialog';
import { TaskProgress } from '@/components/installer/task-progress';
import { useMarkBusy } from '@/hooks/use-busy';
import type { GameState } from '@/hooks/use-game';
import { useOnline } from '@/hooks/use-online';
import { CONTACT_URL, STRINGS } from '@/lib/config';
import { formatDateTime } from '@/lib/format';
import {
    checkPatch,
    exePath,
    fileExists,
    hasGameExe,
    normalizePath,
} from '@/lib/game-files';
import { STORE_NAMES } from '@/lib/game-path';
import type { InstallProgress as Progress, LockedFiles } from '@/lib/install';
import { installPatch } from '@/lib/install';
import { verifySteamGame } from '@/lib/steam';

type Step = 'path' | 'install' | 'done' | 'error';

function StatusAlert({
    status,
    icon,
    children,
}: {
    status: 'accent' | 'success' | 'warning';
    icon?: ReactNode;
    children: ReactNode;
}) {
    return (
        <Alert status={status} className="items-center">
            <Alert.Indicator>{icon}</Alert.Indicator>
            <Alert.Content>
                <Alert.Title className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {children}
                </Alert.Title>
            </Alert.Content>
        </Alert>
    );
}

function UnknownFilesAlert({
    steamId,
    onVerify,
    onRecheck,
}: {
    steamId: string | null;
    onVerify: (steamId: string) => void;
    onRecheck: () => void;
}) {
    return (
        <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
                <Alert.Title>Hra má upravené nebo neznámé soubory</Alert.Title>
                <Alert.Description className="space-y-3">
                    <p>
                        {steamId
                            ? 'Nechte Steam ověřit soubory hry.'
                            : 'Ověřte soubory hry v launcheru, ze kterého ji máte.'}{' '}
                        Vrátí se tím původní soubory, takže přijdete o nainstalované
                        mody.
                    </p>
                    <p>
                        Pokud to nepomůže, čeština zatím nemusí podporovat vaši verzi
                        hry.{' '}
                        <a
                            href={CONTACT_URL}
                            className="text-link underline underline-offset-2"
                        >
                            Napište nám
                        </a>.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {steamId && (
                            <Button size="sm" onPress={() => onVerify(steamId)}>
                                Ověřit ve Steamu
                            </Button>
                        )}
                        <Button size="sm" variant="secondary" onPress={onRecheck}>
                            <RotateCw className="size-4" />
                            Zkontrolovat znovu
                        </Button>
                    </div>
                </Alert.Description>
            </Alert.Content>
        </Alert>
    );
}

function SummaryRow({
    icon,
    label,
    title,
    children,
}: {
    icon: ReactNode;
    label: string;
    title?: string;
    children: ReactNode;
}) {
    return (
        <li className="flex items-center gap-4 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-soft-foreground">
                {icon}
            </span>
            <div className="min-w-0 flex-1 text-sm">
                <p className="text-muted">{label}</p>
                <p title={title} className="truncate font-medium">
                    {children}
                </p>
            </div>
        </li>
    );
}

function folderName(path: string): string {
    return normalizePath(path).split('/').filter(Boolean).pop() ?? path;
}

function lockedFilesMessage({ inUse, noRw, isZip }: LockedFiles): Message {
    return {
        title: 'Chyba - soubory nelze upravit',
        body: (
            <>
                {inUse.length > 0 && (
                    <>
                        <p className="font-semibold">
                            Soubory jsou používány jiným procesem
                        </p>
                        <p className="break-all text-muted">
                            Soubory: {inUse.join(', ')}
                        </p>
                        <h3 className="pt-2 font-semibold">Jak opravit?</h3>
                        <ul className="list-disc ps-5">
                            <li>Zavřete prosím hru a zkuste to znovu.</li>
                            <li>
                                Pokud problém přetrvává, restartujte počítač.
                            </li>
                        </ul>
                    </>
                )}
                {noRw.length > 0 && (
                    <>
                        <p className="font-semibold">
                            {isZip
                                ? 'Nedostatečná práva k zápisu souborů v adresáři'
                                : 'Nedostatečná práva k zápisu/čtení souborů'}
                        </p>
                        {!isZip && (
                            <p className="break-all text-muted">
                                Soubory: {noRw.join(', ')}
                            </p>
                        )}
                        <h3 className="pt-2 font-semibold">Jak opravit?</h3>
                        <ul className="list-disc ps-5">
                            <li>
                                Spusťte instalátor jako administrátor a zkuste
                                to znovu.
                            </li>
                        </ul>
                    </>
                )}
            </>
        ),
    };
}

export function InstallDialog({
    state,
    isOpen,
    onClose,
    onPlay,
    showMessage,
}: {
    state: GameState;
    isOpen: boolean;
    onClose: () => void;
    onPlay: () => void;
    showMessage: (message: Message) => void;
}) {
    const [step, setStep] = useState<Step>('path');
    const [log, setLog] = useState<ReactNode[]>([]);
    const [progress, setProgress] = useState<Progress>({ phase: 'check' });
    const [failure, setFailure] = useState({ reason: '', filesBroken: false });
    const [copied, setCopied] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const abort = useRef<AbortController | null>(null);
    const [editing, setEditing] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const online = useOnline();
    useMarkBusy(step === 'install');
    const { hasUnknownFiles, recheck } = state;
    const latestRecheck = useRef(recheck);
    latestRecheck.current = recheck;

    // steam doesn't say when it's done, so check after returning to the window
    useEffect(() => {
        if (!isOpen || !verifying || !hasUnknownFiles || state.pathLoading) {
            return;
        }

        const check = () => latestRecheck.current();
        window.addEventListener('focus', check);

        return () => window.removeEventListener('focus', check);
    }, [isOpen, verifying, hasUnknownFiles, state.pathLoading]);

    const { game, gamePath, folder, pathLoading } = state;
    const { gameVersion, usablePatches, patchOffset, installedPatch, isFolderOk, isBackup } =
        folder;

    if (!game || !state.gameId) {
        return null;
    }

    const gameId = state.gameId;
    const patch = game.patches[patchOffset];
    const running = step === 'install';
    const isUpdate = gameVersion === 'patched' && patchOffset !== installedPatch;
    const checking = pathLoading && !editing;
    const showSummary =
        !editing &&
        !pathLoading &&
        gamePath !== '' &&
        patch !== undefined &&
        usablePatches[0] === patchOffset &&
        (isFolderOk || isBackup);

    const close = () => {
        if (running) {
            return;
        }

        setStep('path');
        setEditing(false);
        setVerifying(false);
        onClose();
    };

    const browse = async () => {
        const selected = await openFolderDialog({
            directory: true,
            multiple: false,
            defaultPath: gamePath || (await desktopDir()),
            title: 'Vyberte složku s hrou',
        });

        if (typeof selected === 'string') {
            await state.changePath(selected);
        }
    };

    const verify = (steamId: string) => {
        setVerifying(true);
        verifySteamGame(steamId).catch((e) =>
            showMessage({ body: `${STRINGS.steam_open_error} - ${e}` }),
        );
    };

    const install = async () => {
        if (pathLoading || !patch) {
            return;
        }

        const lines: ReactNode[] = ['Probíhá kontrola souborů'];
        const update = () => setLog([...lines]);
        update();
        setProgress({ phase: 'check' });
        setCopied(false);
        setStep('install');

        if (!patch.exe) {
            showMessage({ body: 'Patch nemá exe soubor nebo neexistuje.' });
            setStep('path');

            return;
        }

        const exe = await exePath(gamePath, patch);
        const fits =
            exe !== null &&
            (await fileExists(exe)) &&
            ((await checkPatch(gamePath, patch)) === 'original' || isBackup);

        if (!fits) {
            showMessage({
                body: (await hasGameExe(gamePath, game))
                    ? 'Tento patch není určen pro vaši verzi hry.'
                    : 'Zvolená složka neobsahuje hru.',
            });
            setEditing(true);
            setStep('path');

            return;
        }

        const controller = new AbortController();
        abort.current = controller;
        setCancelling(false);

        const result = await installPatch({
            gameId,
            game,
            gamePath,
            patchOffset,
            installedPatch,
            gameVersion,
            isBackup,
            onProgress: setProgress,
            signal: controller.signal,
            log: {
                add: (line) => {
                    lines.push(line);
                    update();
                },
                replaceLast: (line) => {
                    lines[lines.length - 1] = line;
                    update();
                },
            },
        });

        if (result.status === 'locked') {
            showMessage(lockedFilesMessage(result.files));
            setStep('path');
        } else if (result.status === 'cancelled') {
            setStep('path');
        } else if (result.status === 'error') {
            if (result.revertedToOriginal) {
                state.markUninstalled();
            }

            setFailure({ reason: result.reason, filesBroken: result.filesBroken });
            setStep('error');
        } else {
            state.markInstalled();
            setStep('done');
        }
    };

    const copyLog = async () => {
        const text = [
            `${game.hra} - čeština ${patch?.version ?? ''}`,
            ...log.map(nodeText),
        ].join('\n');

        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
        } catch (e) {
            showMessage({ body: `Log se nepodařilo zkopírovat - ${e}` });
        }
    };

    const title = isUpdate ? 'Aktualizace překladu' : 'Instalace překladu';

    return (
        <Modal.Backdrop
            isOpen={isOpen}
            onOpenChange={(open) => !open && close()}
            isDismissable={!running}
            isKeyboardDismissDisabled={running}
        >
            <Modal.Container size="lg" scroll="inside">
                <Modal.Dialog className="sm:max-w-xl">
                    {!running && <Modal.CloseTrigger />}

                    {step === 'path' && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>{title}</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-4">
                                {state.installs.length > 1 && (
                                    <Select
                                        fullWidth
                                        variant="secondary"
                                        placeholder="Jiná složka"
                                        value={
                                            state.installs.some((i) => i.path === gamePath)
                                                ? gamePath
                                                : null
                                        }
                                        onChange={(key) => {
                                            if (key !== null) {
                                                state.selectInstall(String(key));
                                            }
                                        }}
                                        isDisabled={pathLoading}
                                    >
                                        <Label>
                                            Hru máte nainstalovanou vícekrát, kam češtinu
                                            nainstalovat?
                                        </Label>
                                        <Select.Trigger>
                                            <Select.Value />
                                            <Select.Indicator />
                                        </Select.Trigger>
                                        <Select.Popover maxHeight={320}>
                                            <ListBox>
                                                {state.installs.map(({ store, path }) => (
                                                    <ListBox.Item
                                                        key={path}
                                                        id={path}
                                                        textValue={`${STORE_NAMES[store]} – ${folderName(path)}`}
                                                        className="flex-col items-start gap-0.5"
                                                    >
                                                        <span className="font-medium">
                                                            {STORE_NAMES[store]}
                                                        </span>
                                                        <span title={path} className="text-xs text-muted">
                                                            {folderName(path)}
                                                        </span>
                                                    </ListBox.Item>
                                                ))}
                                            </ListBox>
                                        </Select.Popover>
                                    </Select>
                                )}
                                {checking ? (
                                    <div className="space-y-2">
                                        <TaskProgress label="Probíhá kontrola souborů hry" />
                                        <p className="min-h-5 truncate text-muted">
                                            {state.loadingText}
                                        </p>
                                    </div>
                                ) : showSummary ? (
                                    <>
                                        <ul className="divide-y divide-separator rounded-2xl bg-surface-secondary px-4">
                                            <SummaryRow
                                                icon={<FolderCheck className="size-5" />}
                                                label="Hra nalezena ve složce"
                                                title={gamePath}
                                            >
                                                {folderName(gamePath)}
                                                {state.store && ` (${STORE_NAMES[state.store]})`}
                                            </SummaryRow>
                                            <SummaryRow
                                                icon={<Languages className="size-5" />}
                                                label={`Čeština vydaná ${formatDateTime(patch.release)}`}
                                            >
                                                {patch.changelog} ({patch.version})
                                            </SummaryRow>
                                            {gameVersion === 'patched' && (
                                                <SummaryRow
                                                    icon={<History className="size-5" />}
                                                    label="Teď máte nainstalovanou"
                                                >
                                                    {isUpdate
                                                        ? `Verzi ${state.installedVersion}`
                                                        : 'Stejnou verzi'}
                                                </SummaryRow>
                                            )}
                                        </ul>
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-end gap-2">
                                            <TextField
                                                value={gamePath}
                                                onChange={(path) => {
                                                    setEditing(true);
                                                    state.typePath(path);
                                                }}
                                                fullWidth
                                                variant="secondary"
                                            >
                                                <Label>Cesta ke hře</Label>
                                                <Input placeholder="Vyberte složku s hrou" />
                                            </TextField>
                                            <Button variant="secondary" onPress={browse}>
                                                <FolderOpen className="size-4" />
                                                Vybrat
                                            </Button>
                                        </div>

                                        <Select
                                            fullWidth
                                            variant="secondary"
                                            value={String(patchOffset)}
                                            onChange={(key) => {
                                                if (key !== null) {
                                                    setEditing(true);
                                                    state.selectPatch(Number(key));
                                                }
                                            }}
                                            isDisabled={game.patches.length < 2}
                                        >
                                            <Label>Verze češtiny</Label>
                                            <Select.Trigger>
                                                <Select.Value />
                                                <Select.Indicator />
                                            </Select.Trigger>
                                            <Select.Popover maxHeight={320}>
                                                <ListBox>
                                                    {game.patches.map((p, index) => (
                                                        <ListBox.Item
                                                            key={index}
                                                            id={String(index)}
                                                            textValue={`${p.changelog} (${p.version}) – ${formatDateTime(p.release)}`}
                                                            className="flex-col items-start gap-0.5"
                                                        >
                                                            <span className="font-medium">
                                                                {p.changelog} ({p.version})
                                                            </span>
                                                            <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                                                                {formatDateTime(p.release)}
                                                                {p.public === false && <EarlyAccessChip />}
                                                                {gamePath && !pathLoading && !usablePatches.includes(index) && (
                                                                    <Chip size="sm" color="warning">
                                                                        Není pro vaši verzi hry
                                                                    </Chip>
                                                                )}
                                                            </span>
                                                        </ListBox.Item>
                                                    ))}
                                                </ListBox>
                                            </Select.Popover>
                                        </Select>

                                        {pathLoading ? (
                                            <StatusAlert
                                                status="accent"
                                                icon={<Spinner size="sm" color="current" />}
                                            >
                                                Probíhá kontrola složky
                                            </StatusAlert>
                                        ) : !gamePath ? null : hasUnknownFiles ? (
                                            <UnknownFilesAlert
                                                steamId={state.steamId}
                                                onVerify={verify}
                                                onRecheck={recheck}
                                            />
                                        ) : gameVersion === 'unknown' ||
                                          !usablePatches.includes(patchOffset) ? (
                                            <StatusAlert status="warning">
                                                {usablePatches.length
                                                    ? 'Zvolte jiný patch. Tento patch není určen pro vaši verzi hry.'
                                                    : 'Zdá se, že nemáte zvolenou složku s hrou.'}
                                            </StatusAlert>
                                        ) : usablePatches[0] !== patchOffset && isFolderOk ? (
                                            <StatusAlert status="warning">
                                                K dispozici je novější verze.
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onPress={() => state.selectPatch(usablePatches[0])}
                                                >
                                                    Vybrat nejnovější
                                                </Button>
                                            </StatusAlert>
                                        ) : isFolderOk || isBackup ? (
                                            <StatusAlert
                                                status="success"
                                                icon={<CircleCheck className="size-5" />}
                                            >
                                                {isFolderOk
                                                    ? 'Byla nalezena složka s hrou'
                                                    : `Čeština je již nainstalována (${patch?.version})`}
                                            </StatusAlert>
                                        ) : null}
                                    </>
                                )}
                            </Modal.Body>
                            <Modal.Footer>
                                {showSummary && (
                                    <Button
                                        variant="secondary"
                                        className="mr-auto"
                                        onPress={() => setEditing(true)}
                                    >
                                        Změnit
                                    </Button>
                                )}
                                <Button
                                    isDisabled={
                                        !online ||
                                        pathLoading ||
                                        !usablePatches.includes(patchOffset)
                                    }
                                    onPress={install}
                                >
                                    <Download className="size-4" />
                                    {gameVersion !== 'patched'
                                        ? 'Instalovat'
                                        : installedPatch === patchOffset
                                          ? 'Přeinstalovat'
                                          : 'Aktualizovat'}
                                </Button>
                            </Modal.Footer>
                        </>
                    )}

                    {running && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>{title}</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-4">
                                <InstallProgress progress={progress} />
                                <InstallLogDetails lines={log} />
                            </Modal.Body>
                            {progress.phase === 'download' && (
                                <Modal.Footer>
                                    <Button
                                        variant="secondary"
                                        isDisabled={cancelling}
                                        onPress={() => {
                                            setCancelling(true);
                                            abort.current?.abort();
                                        }}
                                    >
                                        Zrušit
                                    </Button>
                                </Modal.Footer>
                            )}
                        </>
                    )}

                    {step === 'done' && (
                            <Modal.Body className="space-y-4">
                                <DialogSuccess title="Čeština je nainstalovaná" />
                                <div className="flex flex-col gap-2">
                                    <Button
                                        fullWidth
                                        size="lg"
                                        onPress={() => {
                                            close();
                                            onPlay();
                                        }}
                                    >
                                        <Play className="size-5" />
                                        Spustit hru
                                    </Button>
                                    <Button
                                        fullWidth
                                        size="lg"
                                        variant="secondary"
                                        onPress={close}
                                    >
                                        Zavřít
                                    </Button>
                                </div>
                                <InstallLogDetails lines={log} />
                            </Modal.Body>
                    )}

                    {step === 'error' && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>Chyba</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-4">
                                <Alert status="danger">
                                    <Alert.Indicator />
                                    <Alert.Content>
                                        <Alert.Title>
                                            Při instalaci nastala chyba!
                                        </Alert.Title>
                                        <Alert.Description className="space-y-2">
                                            <p>{failure.reason}</p>
                                            {failure.filesBroken && (
                                                <p className="font-semibold">
                                                    Některé soubory hry se nepodařilo
                                                    vrátit. Před spuštěním hry je
                                                    ověřte v launcheru.
                                                </p>
                                            )}
                                            <p>
                                                Pokud se chyba opakuje, pošlete nám
                                                zkopírovaný log.
                                            </p>
                                        </Alert.Description>
                                    </Alert.Content>
                                </Alert>
                                <InstallLogDetails lines={log} />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button
                                    variant="ghost"
                                    onPress={() => openUrl(CONTACT_URL)}
                                >
                                    Kontaktovat nás
                                </Button>
                                <Button variant="secondary" onPress={copyLog}>
                                    {copied ? (
                                        <Check className="size-4" />
                                    ) : (
                                        <Copy className="size-4" />
                                    )}
                                    {copied ? 'Zkopírováno' : 'Kopírovat log'}
                                </Button>
                                <Button isDisabled={!online} onPress={install}>
                                    <RotateCw className="size-4" />
                                    Zkusit znovu
                                </Button>
                            </Modal.Footer>
                        </>
                    )}
                </Modal.Dialog>
            </Modal.Container>
        </Modal.Backdrop>
    );
}
