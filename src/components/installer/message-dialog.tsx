import { Button, Modal } from '@heroui/react';
import { createContext, use, useState } from 'react';
import type { ReactNode } from 'react';

export type Message = {
    title?: string;
    body: ReactNode;
};

const MessageContext = createContext<(message: Message | null) => void>(
    () => {},
);

export function useShowMessage() {
    return use(MessageContext);
}

export function MessageProvider({ children }: { children: ReactNode }) {
    const [message, setMessage] = useState<Message | null>(null);

    return (
        <MessageContext value={setMessage}>
            {children}
            <Modal.Backdrop
                isOpen={message !== null}
                onOpenChange={(open) => !open && setMessage(null)}
            >
                <Modal.Container scroll="inside">
                    <Modal.Dialog className="sm:max-w-lg">
                        <Modal.CloseTrigger />
                        <Modal.Header>
                            <Modal.Heading>
                                {message?.title ?? 'Chyba'}
                            </Modal.Heading>
                        </Modal.Header>
                        <Modal.Body className="space-y-2 text-sm">
                            {message?.body}
                        </Modal.Body>
                        <Modal.Footer>
                            <Button slot="close">Zavřít</Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </MessageContext>
    );
}
