export type InstalledPatch = {
    game: string;
    version: string;
    path: string;
};

const KEY = 'installed_patches';

export function getInstalledPatches(): InstalledPatch[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');

        return Array.isArray(parsed) ? (parsed as InstalledPatch[]) : [];
    } catch {
        return [];
    }
}

export function getInstalledPatch(gameId: string): InstalledPatch | undefined {
    // Older versions stored the id as a number.
    return getInstalledPatches().find((p) => String(p.game) === gameId);
}

export function saveInstalledPatch(patch: InstalledPatch) {
    const patches = getInstalledPatches().filter(
        (p) => String(p.game) !== patch.game,
    );
    patches.push(patch);
    localStorage.setItem(KEY, JSON.stringify(patches));
}

export function removeInstalledPatch(gameId: string) {
    localStorage.setItem(
        KEY,
        JSON.stringify(
            getInstalledPatches().filter((p) => String(p.game) !== gameId),
        ),
    );
}
