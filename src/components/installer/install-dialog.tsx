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
import {
    ArrowRight,
    CircleCheck,
    FolderOpen,
} from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { InstallLog } from '@/components/installer/install-log';
import type { Message } from '@/components/installer/message-dialog';
import type { GameState } from '@/hooks/use-game';
import { formatDateTime } from '@/lib/format';
import { checkPatch, exePath, fileExists } from '@/lib/game-files';
import type { LockedFiles } from '@/lib/install';
import { installPatch } from '@/lib/install';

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
    showMessage,
}: {
    state: GameState;
    isOpen: boolean;
    onClose: () => void;
    showMessage: (message: Message) => void;
}) {
    const [step, setStep] = useState<Step>('path');
    const [log, setLog] = useState<ReactNode[]>([]);
    const { game, gamePath, folder, pathLoading } = state;
    const { gameVersion, usablePatches, patchOffset, installedPatch, isFolderOk, isBackup } =
        folder;

    if (!game || !state.gameId) {
        return null;
    }

    const gameId = state.gameId;
    const patch = game.patches[patchOffset];
    const running = step === 'install';

    const close = () => {
        if (running) {
            return;
        }

        setStep('path');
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

    const install = async () => {
        if (pathLoading || !patch) {
            return;
        }

        const lines: ReactNode[] = ['Probíhá kontrola souborů'];
        const update = () => setLog([...lines]);
        update();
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
            showMessage({ body: 'Zvolená složka neobsahuje hru.' });
            setStep('path');

            return;
        }

        const result = await installPatch({
            gameId,
            game,
            gamePath,
            patchOffset,
            installedPatch,
            gameVersion,
            isBackup,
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
        } else if (result.status === 'error') {
            if (result.revertedToOriginal) {
                state.markUninstalled();
            }

            setStep('error');
        } else {
            state.markInstalled();
            setStep('done');
        }
    };

    const title =
        gameVersion === 'patched' && patchOffset !== installedPatch
            ? 'Aktualizace překladu'
            : 'Instalace překladu';

    return (
        <Modal.Backdrop
            isOpen={isOpen}
            onOpenChange={(open) => !open && close()}
            isDismissable={!running}
            isKeyboardDismissDisabled={running}
        >
            <Modal.Container size="lg" scroll="inside">
                <Modal.Dialog className="sm:max-w-3xl">
                    {!running && <Modal.CloseTrigger />}

                    {step === 'path' && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>{title}</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-4">
                                <div className="flex items-end gap-2">
                                    <TextField
                                        value={gamePath}
                                        onChange={state.changePath}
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
                                    onChange={(key) => key !== null && state.selectPatch(Number(key))}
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
                                                        {gamePath && !usablePatches.includes(index) && (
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
                                ) : !gamePath ? null : gameVersion === 'unknown' ||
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
                            </Modal.Body>
                            <Modal.Footer>
                                <Button
                                    isDisabled={
                                        pathLoading ||
                                        (gameVersion !== 'patched' && !isFolderOk)
                                    }
                                    onPress={install}
                                >
                                    {gameVersion !== 'patched'
                                        ? 'Instalovat'
                                        : installedPatch === patchOffset
                                          ? 'Přeinstalovat'
                                          : 'Aktualizovat'}
                                    <ArrowRight className="size-4" />
                                </Button>
                            </Modal.Footer>
                        </>
                    )}

                    {running && (
                        <>
                            <Modal.Header>
                                <Modal.Heading className="flex items-center gap-3">
                                    <Spinner size="sm" />
                                    Instalace
                                </Modal.Heading>
                            </Modal.Header>
                            <Modal.Body>
                                <InstallLog lines={log} />
                            </Modal.Body>
                        </>
                    )}

                    {(step === 'done' || step === 'error') && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>
                                    {step === 'done' ? 'Hotovo' : 'Chyba'}
                                </Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-4">
                                {step === 'done' ? (
                                    <StatusAlert
                                        status="success"
                                        icon={<CircleCheck className="size-5" />}
                                    >
                                        Instalace byla dokončena.
                                    </StatusAlert>
                                ) : (
                                    <Alert status="danger">
                                        <Alert.Indicator />
                                        <Alert.Content>
                                            <Alert.Title>
                                                Při instalaci nastala chyba!
                                            </Alert.Title>
                                            <Alert.Description>
                                                Pokud se chyba opakuje,
                                                kontaktujte nás.
                                            </Alert.Description>
                                        </Alert.Content>
                                    </Alert>
                                )}
                                <InstallLog lines={log} className="max-h-40" />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button onPress={close}>Zavřít</Button>
                            </Modal.Footer>
                        </>
                    )}
                </Modal.Dialog>
            </Modal.Container>
        </Modal.Backdrop>
    );
}
