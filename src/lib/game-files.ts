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

const MD5_CACHE_KEY = 'md5-cache';
const MD5_CACHE_LIMIT = 2000;
const PARALLEL_CHECKS = 4;

type CachedMd5 = { stamp: string; md5: string };

function loadMd5Cache(): Map<string, CachedMd5> {
    try {
        return new Map(JSON.parse(localStorage.getItem(MD5_CACHE_KEY) ?? '[]'));
    } catch {
        return new Map();
    }
}

const md5Cache = loadMd5Cache();

function cacheMd5(path: string, entry: CachedMd5) {
    // the oldest entries go first
    md5Cache.delete(path);
    md5Cache.set(path, entry);

    for (const oldest of md5Cache.keys()) {
        if (md5Cache.size <= MD5_CACHE_LIMIT) {
            break;
        }

        md5Cache.delete(oldest);
    }

    try {
        localStorage.setItem(MD5_CACHE_KEY, JSON.stringify([...md5Cache]));
    } catch (e) {
        debugPrint('[MD5] Could not save the cache:', e);
    }
}

async function getMd5(
    path: string,
    onProgress?: OnProgress,
): Promise<string | null> {
    // time of the last change and size
    const stamp = await invoke<string>('get_file_stamp', { path }).catch(
        () => null,
    );

    if (stamp === null) {
        return null;
    }

    const cached = md5Cache.get(path);

    if (cached?.stamp === stamp) {
        return cached.md5;
    }

    onProgress?.(`Kontrolování souboru ${await basename(path)}`);

    try {
        const md5 = await invoke<string>('get_md5', { path });
        cacheMd5(path, { stamp, md5 });

        return md5;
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

    let checks: Promise<string | null>[] = [];

    for (const [index, file] of patch.files.entries()) {
        const path = await patchFilePath(gamePath, patch, file);

        if (index % PARALLEL_CHECKS === 0) {
            checks = patch.files
                .slice(index, index + PARALLEL_CHECKS)
                .map(async (next) =>
                    getMd5(await patchFilePath(gamePath, patch, next), onProgress),
                );
        }

        const md5 = await checks[index % PARALLEL_CHECKS];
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
    hasExe: boolean;
    isFolderOk: boolean;
    gameVersion: GameVersion;
    usablePatches: number[];
    patchOffset: number;
    installedPatch: number;
    isBackup: boolean;
};

export const EMPTY_FOLDER_STATE: FolderState = {
    hasExe: false,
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

// the selected patch may be for an edition that isn't in the folder
export async function findExe(
    gamePath: string,
    game: Game,
    patchOffset: number,
): Promise<string | null> {
    for (const patch of [game.patches[patchOffset], ...game.patches]) {
        if (
            patch?.exe &&
            isSafeRelativePath(patch.exe) &&
            (await hasExe(gamePath, patch))
        ) {
            return exePath(gamePath, patch);
        }
    }

    return null;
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
        hasExe: true,
        isFolderOk: gameVersion !== 'unknown',
        gameVersion,
        usablePatches,
        patchOffset: offset,
        installedPatch: gameVersion === 'patched' ? offset : -1,
        isBackup,
    };
}
