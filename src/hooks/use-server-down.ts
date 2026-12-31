import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import {
    isServerDown,
    setServerDown,
    subscribeServerStatus,
} from '@/lib/server-status';

const RETRY_AFTER = 30 * 1000;

export function useServerDown(): boolean {
    return useSyncExternalStore(subscribeServerStatus, isServerDown);
}

async function checkServer() {
    try {
        await api.appVersion();
        setServerDown(false);
    } catch (e) {
        console.error('Server je stále nedostupný:', e);
    }
}

// keeps checking until the server is back, use it only once
export function useServerRetry() {
    const serverDown = useServerDown();
    const [checking, setChecking] = useState(false);

    useEffect(() => {
        if (!serverDown) {
            return;
        }

        const interval = setInterval(checkServer, RETRY_AFTER);

        return () => clearInterval(interval);
    }, [serverDown]);

    const retry = async () => {
        setChecking(true);
        await checkServer();
        setChecking(false);
    };

    return { serverDown, checking, retry };
}
