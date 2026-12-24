export type InstalledPatch = {
    game: string;
    version: string;
    path: string;
    missing?: boolean;
    otherEditionVersion?: string;
};

export function isOutdated(patch: InstalledPatch, latestVersion: string): boolean {
    return (
        latestVersion !== patch.version &&
        latestVersion !== patch.otherEditionVersion
    );
}

const KEY = 'installed_patches';

const listeners = new Set<() => void>();

export function subscribeInstalledPatches(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

export function readInstalledPatches(): string {
    return localStorage.getItem(KEY) ?? '[]';
}

function write(patches: InstalledPatch[]) {
    localStorage.setItem(KEY, JSON.stringify(patches));
    listeners.forEach((listener) => listener());
}

function parseAll(raw: string): InstalledPatch[] {
    try {
        const parsed: unknown = JSON.parse(raw);

        return Array.isArray(parsed) ? (parsed as InstalledPatch[]) : [];
    } catch {
        return [];
    }
}

export function parseInstalledPatches(raw: string): InstalledPatch[] {
    return parseAll(raw).filter((p) => !p.missing);
}

export function getInstalledPatches(): InstalledPatch[] {
    return parseInstalledPatches(readInstalledPatches());
}

export function getInstalledPatch(gameId: string): InstalledPatch | undefined {
    // Older versions stored the id as a number.
    return getInstalledPatches().find((p) => String(p.game) === gameId);
}

export function getSavedPath(gameId: string): string | undefined {
    return parseAll(readInstalledPatches()).find(
        (p) => String(p.game) === gameId,
    )?.path;
}

export function markPatchMissing(gameId: string) {
    if (getInstalledPatch(gameId)) {
        write(
            parseAll(readInstalledPatches()).map((p) =>
                String(p.game) === gameId ? { ...p, missing: true } : p,
            ),
        );
    }
}

export function saveInstalledPatch(patch: InstalledPatch) {
    const patches = parseAll(readInstalledPatches()).filter(
        (p) => String(p.game) !== patch.game,
    );
    patches.push(patch);
    write(patches);
}

export function removeInstalledPatch(gameId: string) {
    write(
        parseAll(readInstalledPatches()).filter(
            (p) => String(p.game) !== gameId,
        ),
    );
}
