import { useEffect, useSyncExternalStore } from 'react';

let running = 0;
const listeners = new Set<() => void>();

function change(by: number) {
    running += by;
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

export function useBusy(): boolean {
    return useSyncExternalStore(subscribe, () => running > 0);
}

export function useMarkBusy(active: boolean) {
    useEffect(() => {
        if (!active) {
            return;
        }

        change(1);

        return () => change(-1);
    }, [active]);
}
