import { useEffect, useState } from 'react';
import { useAuthVersion } from '@/hooks/use-auth';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import {
    activeMessages,
    parseMessages,
    readDismissed,
    saveDismissed,
} from '@/lib/messages';
import type { ServerMessage } from '@/lib/messages';

const RELOAD_AFTER = 60 * 60 * 1000;

export function useServerMessages() {
    const online = useOnline();
    const authVersion = useAuthVersion();
    const [messages, setMessages] = useState<ServerMessage[]>([]);
    const [dismissed, setDismissed] = useState(readDismissed);

    useEffect(() => {
        if (!online) {
            return;
        }

        let ignore = false;
        let loadedAt = 0;

        const load = () => {
            if (Date.now() - loadedAt < RELOAD_AFTER) {
                return;
            }

            loadedAt = Date.now();
            api.messages()
                .then((data) => {
                    if (!ignore) {
                        setMessages(parseMessages(data.messages));
                    }
                })
                .catch((e) => console.error('Zprávy ze serveru nelze načíst:', e));
        };

        load();
        window.addEventListener('focus', load);

        return () => {
            ignore = true;
            window.removeEventListener('focus', load);
        };
    }, [online, authVersion]);

    const dismiss = (id: string) => {
        const ids = [...dismissed, id];
        setDismissed(ids);
        saveDismissed(ids);
    };

    return { messages: activeMessages(messages, dismissed), dismiss };
}
