let down = false;
const listeners = new Set<() => void>();

export function setServerDown(value: boolean) {
    if (down !== value) {
        down = value;
        listeners.forEach((listener) => listener());
    }
}

export function isServerDown(): boolean {
    return down;
}

export function subscribeServerStatus(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}
