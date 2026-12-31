import { Button, Modal } from '@heroui/react';
import { ExternalLink } from 'lucide-react';
import { cancelLogin } from '@/hooks/use-auth';
import { reopenAuthorize } from '@/lib/authorize';

export function LoginDialog({ isOpen }: { isOpen: boolean }) {
    return (
        <Modal.Backdrop
            isOpen={isOpen}
            onOpenChange={(open) => !open && cancelLogin()}
        >
            <Modal.Container size="sm">
                <Modal.Dialog>
                    <Modal.CloseTrigger />
                    <Modal.Header>
                        <Modal.Heading>Přihlášení</Modal.Heading>
                    </Modal.Header>
                    <Modal.Body className="flex items-center gap-4 text-sm">
                        <p>
                            V prohlížeči se otevřela stránka Spyker Týmu. Přihlaste
                            se a povolte instalátoru přístup.
                        </p>
                    </Modal.Body>
                    <Modal.Footer>
                        <Button variant="secondary" onPress={cancelLogin}>
                            Zrušit
                        </Button>
                        <Button
                            onPress={() =>
                                reopenAuthorize().catch((e) =>
                                    console.error('Prohlížeč nelze otevřít:', e),
                                )
                            }
                        >
                            <ExternalLink className="size-4" />
                            Otevřít znovu
                        </Button>
                    </Modal.Footer>
                </Modal.Dialog>
            </Modal.Container>
        </Modal.Backdrop>
    );
}
