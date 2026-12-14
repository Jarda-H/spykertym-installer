import { Alert, Button, Modal } from '@heroui/react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Download, ExternalLink, RotateCw } from 'lucide-react';
import { useRef, useState } from 'react';
import logo from '@/assets/logo.png';
import { InstallLogDetails } from '@/components/installer/install-log';
import {
    downloadDetail,
    downloadRemaining,
    TaskProgress,
} from '@/components/installer/task-progress';
import { useOnline } from '@/hooks/use-online';
import { RELEASES_URL } from '@/lib/config';
import type { DownloadState } from '@/lib/download';
import { EMPTY_DOWNLOAD, runDownload } from '@/lib/download';

type Step = 'confirm' | 'running' | 'error';

export function AppUpdateDialog({
    version,
    update,
    isOpen,
    onClose,
}: {
    version: string;
    update: { version: string; link: string };
    isOpen: boolean;
    onClose: () => void;
}) {
    const online = useOnline();
    const [step, setStep] = useState<Step>('confirm');
    const [progress, setProgress] = useState<DownloadState>(EMPTY_DOWNLOAD);
    const [cancelling, setCancelling] = useState(false);
    const [error, setError] = useState('');
    const abort = useRef<AbortController | null>(null);
    const running = step === 'running';
    const downloaded = progress.percentage === 100;

    const close = () => {
        if (running) {
            return;
        }

        setStep('confirm');
        onClose();
    };

    const start = async () => {
        const controller = new AbortController();
        abort.current = controller;
        setProgress(EMPTY_DOWNLOAD);
        setCancelling(false);
        setStep('running');

        try {
            await runDownload(
                'update_the_app',
                { url: update.link },
                controller.signal,
                setProgress,
            );
        } catch (e) {
            if (controller.signal.aborted) {
                setStep('confirm');

                return;
            }

            setError(String(e));
            setStep('error');
        }
    };

    return (
        <Modal.Backdrop
            isOpen={isOpen}
            onOpenChange={(open) => !open && close()}
            isDismissable={!running}
            isKeyboardDismissDisabled={running}
        >
            <Modal.Container size="md" scroll="inside">
                <Modal.Dialog>
                    {!running && <Modal.CloseTrigger />}

                    {step === 'confirm' && (
                        <Modal.Body className="space-y-5">
                            <div className="flex flex-col items-center gap-2 pt-2 text-center">
                                <img src={logo} alt="" className="size-16" />
                                <Modal.Heading className="text-xl font-semibold">
                                    Nová verze installeru
                                </Modal.Heading>
                                <p>
                                    Po stažení se installer sám restartuje.
                                </p>
                            </div>
                            <dl className="divide-y divide-separator rounded-2xl bg-surface-secondary px-4">
                                <div className="flex justify-between gap-4 py-3">
                                    <dt>Nová verze</dt>
                                    <dd className="flex gap-3 font-medium text-foreground">
                                        <a
                                            href={RELEASES_URL}
                                            className="text-link underline underline-offset-2"
                                        >
                                            Co je nového
                                        </a>
                                        {update.version}
                                    </dd>
                                </div>
                                <div className="flex justify-between gap-4 py-3">
                                    <dt>Vaše verze</dt>
                                    <dd className="font-medium text-foreground">
                                        {version}
                                    </dd>
                                </div>
                            </dl>
                            <div className="flex flex-col gap-2">
                                <Button
                                    fullWidth
                                    size="lg"
                                    isDisabled={!online}
                                    onPress={start}
                                >
                                    <Download className="size-5" />
                                    Aktualizovat
                                </Button>
                                <Button
                                    fullWidth
                                    size="lg"
                                    variant="secondary"
                                    onPress={close}
                                >
                                    Později
                                </Button>
                            </div>
                        </Modal.Body>
                    )}

                    {running && (
                        <>
                            <Modal.Header>
                                <Modal.Heading>Aktualizace installeru</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="space-y-2">
                                <TaskProgress
                                    label={
                                        downloaded
                                            ? 'Installer se restartuje'
                                            : (downloadRemaining(progress) ??
                                              'Stahování nové verze')
                                    }
                                    percent={progress.percentage}
                                />
                                <p className="min-h-5 text-right tabular-nums">
                                    {downloadDetail(progress)}
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button
                                    variant="secondary"
                                    isDisabled={cancelling || downloaded}
                                    onPress={() => {
                                        setCancelling(true);
                                        abort.current?.abort();
                                    }}
                                >
                                    Zrušit
                                </Button>
                            </Modal.Footer>
                        </>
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
                                            Při aktualizaci nastala chyba!
                                        </Alert.Title>
                                        <Alert.Description>
                                            Pokud se chyba opakuje, stáhněte si
                                            novou verzi ručně.
                                        </Alert.Description>
                                    </Alert.Content>
                                </Alert>
                                <InstallLogDetails lines={[error]} />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button
                                    variant="secondary"
                                    onPress={() => openUrl(RELEASES_URL)}
                                >
                                    <ExternalLink className="size-4" />
                                    Stáhnout ručně
                                </Button>
                                <Button isDisabled={!online} onPress={start}>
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
