import { Button, Modal } from '@heroui/react';
import { RotateCw } from 'lucide-react';
import { createContext, use, useState } from 'react';
import type { ReactNode } from 'react';

export type Message = {
    title?: string;
    body: ReactNode;
    type?: 'close' | 'retry';
};

const MessageContext = createContext<(message: Message | null) => void>(
    () => {},
);

export function useShowMessage() {
    return use(MessageContext);
}

export function MessageProvider({ children }: { children: ReactNode }) {
    const [message, setMessage] = useState<Message | null>(null);
    const canClose = message?.type !== 'retry';

    return (
        <MessageContext value={setMessage}>
            {children}
            <Modal.Backdrop
                isOpen={message !== null}
                onOpenChange={(open) => !open && setMessage(null)}
                isDismissable={canClose}
                isKeyboardDismissDisabled={!canClose}
            >
                <Modal.Container scroll="inside">
                    <Modal.Dialog className="sm:max-w-lg">
                        {canClose && <Modal.CloseTrigger />}
                        <Modal.Header>
                            <Modal.Heading>
                                {message?.title ?? 'Chyba'}
                            </Modal.Heading>
                        </Modal.Header>
                        <Modal.Body className="space-y-2 text-sm">
                            {message?.body}
                        </Modal.Body>
                        <Modal.Footer>
                            {canClose ? (
                                <Button slot="close">Zavřít</Button>
                            ) : (
                                <Button onPress={() => location.reload()}>
                                    <RotateCw className="size-4" />
                                    Zkusit znovu
                                </Button>
                            )}
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </MessageContext>
    );
}
