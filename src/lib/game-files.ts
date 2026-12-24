import { invoke } from '@tauri-apps/api/core';
import { basename, join } from '@tauri-apps/api/path';
import type { Game, Patch, PatchFile } from '@/lib/api';
import { debugPrint } from '@/lib/config';

export type GameVersion = 'unknown' | 'original' | 'patched';

export type OnProgress = (text: string) => void;

export function normalizePath(path: string): string {
    return path.replace(/\\/g, '/');
}

/** A path from the server must stay inside the game folder. */
export function isSafeRelativePath(path: string): boolean {
    const normalized = normalizePath(path);

    return (
        normalized !== '' &&
        !normalized.startsWith('/') &&
        !normalized.includes(':') &&
        !normalized.split('/').includes('..')
    );
}

export async function fileExists(path: string): Promise<boolean> {
    return (await invoke<string>('file_exists', { path })) === 'true';
}

export function patchFilePath(
    gamePath: string,
    patch: Patch,
    file: PatchFile,
): Promise<string> {
    return patch.unzip_path
        ? join(gamePath, normalizePath(patch.unzip_path), normalizePath(file.path))
        : join(gamePath, normalizePath(file.path));
}

let md5Cache = new Map<string, string | null>();

export function clearMd5Cache() {
    md5Cache = new Map();
}

async function getMd5(
    path: string,
    onProgress?: OnProgress,
): Promise<string | null> {
    onProgress?.(`Kontrolování souboru ${await basename(path)}`);
    const modified = await invoke<string>('get_last_modified', { path }).catch(
        () => null,
    );
    const key = `${path}_${modified}`;

    if (md5Cache.has(key)) {
        return md5Cache.get(key) ?? null;
    }

    try {
        const hash = await invoke<string>('get_md5', { path });
        md5Cache.set(key, hash);

        return hash;
    } catch {
        debugPrint(`[MD5] Could not get MD5 for ${path}`);

        return null;
    }
}

export async function checkPatch(
    gamePath: string,
    patch: Patch,
    onProgress?: OnProgress,
): Promise<GameVersion> {
    let patched = 0;
    let original = 0;

    for (const file of patch.files) {
        const path = await patchFilePath(gamePath, patch, file);
        const md5 = await getMd5(path, onProgress);
        debugPrint(
            `[MD5] ${path} | is: ${md5} | original: ${file.old} | patched: ${file.new}`,
        );

        if (md5 !== null && md5 === file.new && !original) {
            patched++;
        } else if (md5 !== null && md5 === file.old && !patched) {
            original++;
        } else {
            return patch.unzip_path !== undefined ? 'original' : 'unknown';
        }
    }

    return patched === patch.files.length && patched > 0
        ? 'patched'
        : 'original';
}

async function hasBackup(gamePath: string, patch: Patch): Promise<boolean> {
    const file = patch.files[0];

    if (!file) {
        return false;
    }

    const path = await patchFilePath(gamePath, patch, file);

    if (patch.unzip_path !== undefined) {
        return fileExists(path);
    }

    const backup = `${path}.backup`;

    return (await fileExists(backup)) && (await getMd5(backup)) === file.old;
}

export type FolderState = {
    isFolderOk: boolean;
    gameVersion: GameVersion;
    usablePatches: number[];
    patchOffset: number;
    installedPatch: number;
    isBackup: boolean;
};

export const EMPTY_FOLDER_STATE: FolderState = {
    isFolderOk: false,
    gameVersion: 'unknown',
    usablePatches: [],
    patchOffset: 0,
    installedPatch: -1,
    isBackup: false,
};

export async function exePath(
    gamePath: string,
    patch: Patch | undefined,
): Promise<string | null> {
    return patch?.exe ? join(gamePath, normalizePath(patch.exe)) : null;
}

async function hasExe(gamePath: string, patch: Patch): Promise<boolean> {
    const exe = await exePath(gamePath, patch);

    return exe !== null && (await fileExists(exe));
}

export async function hasGameExe(gamePath: string, game: Game): Promise<boolean> {
    const found = await Promise.all(
        game.patches.map((patch) => hasExe(gamePath, patch)),
    );

    return found.includes(true);
}

// updates are applied to the backups
async function fitsBackups(gamePath: string, patch: Patch): Promise<boolean> {
    if (!patch.files.length) {
        return false;
    }

    for (const file of patch.files) {
        if (!file.old) {
            return false;
        }

        const path = await patchFilePath(gamePath, patch, file);
        const original = (await getMd5(`${path}.backup`)) ?? (await getMd5(path));

        if (original !== file.old) {
            return false;
        }
    }

    return true;
}

export async function detectFolderState(
    game: Game,
    gamePath: string,
    patchOffset: number,
    onProgress?: OnProgress,
): Promise<FolderState> {
    const exeFound = gamePath
        ? await Promise.all(game.patches.map((patch) => hasExe(gamePath, patch)))
        : [];

    if (!exeFound.includes(true)) {
        return { ...EMPTY_FOLDER_STATE, patchOffset };
    }

    onProgress?.('Kontrolování složky s hrou');
    let gameVersion: GameVersion = 'unknown';
    let offset = 0;
    let isBackup = false;
    const usablePatches: number[] = [];

    for (const [index, patch] of game.patches.entries()) {
        const version = await checkPatch(gamePath, patch, onProgress);

        if (version === 'patched') {
            gameVersion = 'patched';
            offset = index;
            usablePatches.push(index);
            isBackup ||= await hasBackup(gamePath, patch);
        } else if (version === 'original' && (exeFound[index] || !patch.exe)) {
            if (gameVersion !== 'patched') {
                gameVersion = 'original';
            }
            usablePatches.push(index);
        }
    }

    if (gameVersion === 'patched') {
        for (const [index, patch] of game.patches.entries()) {
            if (
                !usablePatches.includes(index) &&
                exeFound[index] &&
                (await fitsBackups(gamePath, patch))
            ) {
                usablePatches.push(index);
            }
        }

        // the newest first
        usablePatches.sort((a, b) => a - b);
    } else if (usablePatches.length) {
        offset = usablePatches[0];
    }

    debugPrint(`[MD5] Game version: ${gameVersion}, patch: ${offset}`);

    return {
        isFolderOk: gameVersion !== 'unknown',
        gameVersion,
        usablePatches,
        patchOffset: offset,
        installedPatch: gameVersion === 'patched' ? offset : -1,
        isBackup,
    };
}
