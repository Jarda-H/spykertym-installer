import { Alert, Button, Modal } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { DialogSuccess } from '@/components/installer/dialog-success';
import { InstallLogDetails } from '@/components/installer/install-log';
import { TaskProgress } from '@/components/installer/task-progress';
import { useMarkBusy } from '@/hooks/use-busy';
import type { GameState } from '@/hooks/use-game';
import { uninstallPatch } from '@/lib/install';
import { getInstalledPatch } from '@/lib/installed-patches';

type Step = 'confirm' | 'running' | 'done' | 'error';

export function UninstallDialog({
    state,
    isOpen,
    onClose,
}: {
    state: GameState;
    isOpen: boolean;
    onClose: () => void;
}) {
    const [step, setStep] = useState<Step>('confirm');
    const [log, setLog] = useState<ReactNode[]>([]);
    const { game, gameId, gamePath, folder } = state;
    useMarkBusy(step === 'running');

    if (!game || !gameId) {
        return null;
    }

    const running = step === 'running';

    const close = () => {
        if (running) {
            return;
        }

        setStep('confirm');
        onClose();
    };

    const uninstall = async () => {
        const lines: ReactNode[] = [];
        setLog([]);
        setStep('running');

        const ok = await uninstallPatch({
            gameId,
            game,
            gamePath,
            patchOffset: folder.patchOffset,
            installedPatch: folder.installedPatch,
            isBackup: folder.isBackup,
            installedVersion: getInstalledPatch(gameId)?.version,
            log: {
                add: (line) => {
                    lines.push(line);
                    setLog([...lines]);
                },
                replaceLast: (line) => {
                    lines[lines.length - 1] = line;
                    setLog([...lines]);
                },
            },
        });

        if (ok) {
            state.markUninstalled();
        }

        setStep(ok ? 'done' : 'error');
    };

    return (
        <Modal.Backdrop
            isOpen={isOpen}
            onOpenChange={(open) => !open && close()}
            isDismissable={!running}
            isKeyboardDismissDisabled={running}
        >
            <Modal.Container size="md">
                <Modal.Dialog>
                    {!running && <Modal.CloseTrigger />}
                    {step !== 'done' && (
                        <Modal.Header>
                            <Modal.Heading>
                                {step === 'confirm'
                                    ? 'Odinstalovat češtinu?'
                                    : step === 'running'
                                      ? 'Odinstalace překladu'
                                      : 'Chyba'}
                            </Modal.Heading>
                        </Modal.Header>
                    )}
                    <Modal.Body className="space-y-4">
                        {step === 'confirm' && (
                            <>
                                <p className="text-sm text-muted">
                                    Hra se vrátí do původního stavu.
                                </p>
                                {!folder.isBackup && (
                                    <Alert status="warning">
                                        <Alert.Indicator />
                                        <Alert.Content>
                                            <Alert.Description>
                                                Zazálohované soubory byly
                                                smazány. Přeinstalujte hru
                                                manuálně.
                                            </Alert.Description>
                                        </Alert.Content>
                                    </Alert>
                                )}
                            </>
                        )}
                        {running && (
                            <TaskProgress label="Probíhá odinstalace" />
                        )}
                        {step === 'done' && (
                            <>
                                <DialogSuccess title="Čeština je odinstalovaná" />
                                <Button
                                    fullWidth
                                    size="lg"
                                    variant="secondary"
                                    onPress={close}
                                >
                                    Zavřít
                                </Button>
                            </>
                        )}
                        {step === 'error' && (
                            <Alert status="danger">
                                <Alert.Indicator />
                                <Alert.Content>
                                    <Alert.Title>
                                        Při odinstalaci nastala chyba!
                                    </Alert.Title>
                                </Alert.Content>
                            </Alert>
                        )}
                        {step !== 'confirm' && <InstallLogDetails lines={log} />}
                    </Modal.Body>
                    {step === 'confirm' && (
                        <Modal.Footer>
                            <Button variant="secondary" onPress={close}>
                                Zrušit
                            </Button>
                            {folder.isBackup && (
                                <Button variant="danger" onPress={uninstall}>
                                    <Trash2 className="size-4" />
                                    Odinstalovat
                                </Button>
                            )}
                        </Modal.Footer>
                    )}
                    {step === 'error' && (
                        <Modal.Footer>
                            <Button onPress={close}>Zavřít</Button>
                        </Modal.Footer>
                    )}
                </Modal.Dialog>
            </Modal.Container>
        </Modal.Backdrop>
    );
}
