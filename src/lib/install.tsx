import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { basename, join } from '@tauri-apps/api/path';
import type { ReactNode } from 'react';
import type { Game } from '@/lib/api';
import { sendInstallLog, serverUrl } from '@/lib/api';
import { debugPrint } from '@/lib/config';
import type { DownloadState } from '@/lib/download';
import { EMPTY_DOWNLOAD, runDownload } from '@/lib/download';
import { formatSize } from '@/lib/format';
import type { GameVersion } from '@/lib/game-files';
import { fileExists, normalizePath, patchFilePath } from '@/lib/game-files';
import { downloadReason, filesReason, unzipReason } from '@/lib/install-errors';

export type InstallLog = {
    add: (line: ReactNode) => void;
    replaceLast: (line: ReactNode) => void;
};

export type InstallProgress =
    | { phase: 'check' }
    | ({ phase: 'download' } & DownloadState)
    | { phase: 'apply'; done: number; total: number | null };

export type InstallContext = {
    gameId: string;
    game: Game;
    gamePath: string;
    patchOffset: number;
    installedPatch: number;
    gameVersion: GameVersion;
    isBackup: boolean;
    log: InstallLog;
    onProgress: (progress: InstallProgress) => void;
    signal: AbortSignal;
};

export type LockedFiles = { inUse: string[]; noRw: string[]; isZip: boolean };

export type InstallResult =
    | { status: 'done' }
    | { status: 'cancelled' }
    | { status: 'locked'; files: LockedFiles }
    | {
          status: 'error';
          revertedToOriginal: boolean;
          reason: string;
          // some game files are left neither original nor translated
          filesBroken: boolean;
      };

type CheckedFile = { file: string; reason: 'Already in use' | 'No rw' };

type InstallFilesError = {
    error: string;
    from: string;
    to: string;
    rollback_failed: string[];
};

const BAD_PACKAGE = 'Balíček s češtinou je poškozený. Dejte nám o tom prosím vědět.';

async function findLockedFiles(
    ctx: InstallContext,
    isZip: boolean,
): Promise<LockedFiles | null> {
    const patch = ctx.game.patches[ctx.patchOffset];
    const files = await Promise.all(
        patch.files.map((file) => patchFilePath(ctx.gamePath, patch, file)),
    );
    const check = () =>
        invoke<CheckedFile[]>('check_files', {
            files,
            basePath: ctx.gamePath,
            isZip,
        });

    let checked = await check();

    // An antivirus scanning the files lets go after a moment.
    for (
        let attempt = 0;
        attempt < 3 && checked.some((f) => f.reason === 'Already in use');
        attempt++
    ) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        checked = await check();
    }

    if (!checked.length) {
        return null;
    }

    return {
        inUse: checked
            .filter((f) => f.reason === 'Already in use')
            .map((f) => f.file),
        noRw: checked.filter((f) => f.reason === 'No rw').map((f) => f.file),
        isZip,
    };
}

async function sendLog(ctx: InstallContext, log: string[], success: boolean) {
    const patch = ctx.game.patches[ctx.patchOffset];
    const timestamp = new Date().getTime().toString();
    const auth = await invoke<string>(
        'create_sha256_hash_from_timestamp_with_salt',
        { timestamp },
    );

    await sendInstallLog(success ? 'post/log' : 'post/error', {
        timestamp,
        auth,
        success,
        data: {
            game: ctx.gameId,
            version: ctx.gameVersion,
            path: ctx.gamePath,
            log,
            soubor: patch.version,
            app_version: await getVersion(),
            ...(ctx.patchOffset !== 0 && { old_patch: patch.version }),
        },
    });
}

export async function installPatch(ctx: InstallContext): Promise<InstallResult> {
    const { game, gamePath, log } = ctx;
    const patch = game.patches[ctx.patchOffset];
    const isZip = patch.unzip_path !== undefined;

    const locked = await findLockedFiles(ctx, isZip);

    const jsonLog: string[] = [];

    if (ctx.gameVersion === 'patched') {
        const installed = game.patches[ctx.installedPatch]?.version ?? '?';
        jsonLog.push(`[init] Už je nainstalovaná čeština ${installed}`);
    }

    if (locked) {
        if (locked.inUse.length) {
            jsonLog.push(`[ERROR] Používá jiný proces: ${locked.inUse.join(', ')}`);
        }

        if (locked.noRw.length) {
            jsonLog.push(`[ERROR] Chybí práva: ${locked.noRw.join(', ')}`);
        }

        sendLog(ctx, jsonLog, false).catch((err) =>
            console.error('Chybu nelze odeslat:', err),
        );

        return { status: 'locked', files: locked };
    }

    const isPatch = patch.files[0]?.old !== undefined;
    const downloadUrl = serverUrl(patch.zip_url);
    const filename = new URL(downloadUrl).pathname.split('/').pop() ?? '';
    const zipFolder = filename.replace(/\.[^.]*$/, '');
    let error = false;
    let reason = '';
    let filesBroken = false;
    const fail = (message: ReactNode, logLine: string, why: string) => {
        log.add(message);
        jsonLog.push(`[ERROR] ${logLine}`);
        error = true;
        // the first error causes the others
        reason ||= why;
    };

    ctx.onProgress({ phase: 'download', ...EMPTY_DOWNLOAD });
    log.replaceLast('Stahuji zip s češtinou');
    jsonLog.push(
        isPatch
            ? '[init] Stahování zipu s patch soubory'
            : '[init] Stahování zipu s češtinou',
    );
    debugPrint(`[install] Downloading zip: ${downloadUrl}`);

    try {
        const size = await runDownload(
            'download',
            { url: downloadUrl, filename },
            ctx.signal,
            (state) => {
                const speed =
                    state.speed === null ? '' : ` (${formatSize(state.speed)}/s)`;

                ctx.onProgress({ phase: 'download', ...state });
                log.replaceLast(
                    state.percentage === null
                        ? `Stahování: ${formatSize(state.downloaded)}${speed}`
                        : `Stahování: ${Math.round(state.percentage)} % - ${formatSize(state.downloaded)} z ${formatSize(state.total)}${speed}`,
                );
            },
        );
        log.replaceLast('Zip byl stažen');

        jsonLog.push(`[OK] ZIP ${formatSize(size)}`);
        jsonLog.push('[OK] Zip byl stažen');
    } catch (err) {
        if (ctx.signal.aborted) {
            return { status: 'cancelled' };
        }

        const message = `Chyba při stahování zipu - ${err}`;
        fail(message, message, downloadReason(String(err)));
    }

    let patchFiles: string[] = [];

    if (!error) {
        ctx.onProgress({ phase: 'apply', done: 0, total: null });

        try {
            patchFiles = await invoke<string[]>('unzip_file', {
                path: filename,
            });
            log.add('Zip byl extrahován');
            jsonLog.push('[OK] Zip byl extrahován');
        } catch (err) {
            const message = `Chyba při extrahování zipu - ${err}`;
            fail(message, message, unzipReason(String(err)));
        }
    }

    if (!error && patchFiles.length === 0) {
        fail(
            'Zip neobsahuje žádné soubory',
            'Zip neobsahuje žádné soubory',
            BAD_PACKAGE,
        );
    }

    let revertedToOriginal = false;

    if (!error && isPatch) {
        const patchedBackups: string[] = [];
        debugPrint('[install] Patching files:', patchFiles);
        const reportPatched = () =>
            ctx.onProgress({
                phase: 'apply',
                done: patchedBackups.length,
                total: patchFiles.length,
            });
        reportPatched();

        await Promise.all(
            patchFiles.map(async (patchFilePath) => {
                if (error) {
                    return;
                }

                let patchName = await basename(patchFilePath);

                if (!patchName.endsWith('.patch')) {
                    const message = `Soubor ${patchName} nekončí .patch`;
                    fail(message, message, BAD_PACKAGE);

                    return;
                }

                patchName = patchName.slice(0, -'.patch'.length);
                const file = patch.files.find((f) => f.patch === patchName);

                if (!file) {
                    const message = `Soubor ${patchName} nebyl nalezen v seznamu souborů`;
                    fail(message, message, BAD_PACKAGE);

                    return;
                }

                const target = await join(gamePath, normalizePath(file.path));
                const backup = `${target}.backup`;
                log.add(`Začalo upravování ${file.patch}`);

                try {
                    // Updating a translation patches the original (the backup)
                    await invoke('patch_file', {
                        path:
                            ctx.isBackup &&
                            ctx.gameVersion === 'patched' &&
                            (await fileExists(backup))
                                ? backup
                                : target,
                        patch: patchFilePath,
                        base: gamePath,
                    });
                    log.add(`Soubor ${file.patch} byl upraven`);
                    jsonLog.push(`[OK] Soubor ${file.patch} byl upraven`);
                    patchedBackups.push(backup);
                    reportPatched();
                } catch (err) {
                    const message = String(err);

                    fail(
                        message === 'wrong source' ? (
                            <>
                                U souboru {file.patch} - <b>nesedí hash</b>,
                                zkontrolujte jestli už nemáte patch
                                nainstalovaný, popř. ověřte integritu hry
                            </>
                        ) : (
                            `Chyba při úpravě souboru ${file.patch} - ${message}`
                        ),
                        `xdelta3 ${message}`,
                        filesReason(message),
                    );
                }
            }),
        );

        // Keep all files on one version.
        if (error && patchedBackups.length) {
            let rollbackError = false;

            for (const backup of patchedBackups) {
                await invoke('backup_renew', { path: backup, base: gamePath }).catch((err) => {
                    jsonLog.push(
                        `[ERROR] Nepodařilo se vrátit ${backup} - ${err}`,
                    );
                    rollbackError = true;
                });
            }

            if (rollbackError) {
                filesBroken = true;
                log.add(
                    <b>
                        Některé soubory se nepodařilo vrátit, ověřte soubory hry
                        v launcheru
                    </b>,
                );
            } else {
                log.add('Upravené soubory byly vráceny do původního stavu');
                revertedToOriginal = ctx.gameVersion === 'patched';
            }
        }
    } else if (!error) {
        const tmp = await invoke<string>('get_temp_dir');
        let extractedRoot = normalizePath(await join(tmp, zipFolder));

        if (!extractedRoot.endsWith('/')) {
            extractedRoot += '/';
        }

        // Files of the installed version are ours: no backup of them
        const installed =
            ctx.gameVersion === 'patched'
                ? game.patches[ctx.installedPatch]
                : undefined;
        const ownFiles = (installed?.files ?? []).map((f) =>
            normalizePath(f.path),
        );
        const items = await Promise.all(
            patchFiles.map(async (newFile) => {
                const normalized = normalizePath(newFile);
                const relative = (
                    normalized.startsWith(extractedRoot)
                        ? normalized.slice(extractedRoot.length)
                        : normalized
                ).replace(/^\/+/, '');
                const to = patch.unzip_path
                    ? await join(
                          gamePath,
                          normalizePath(patch.unzip_path),
                          relative,
                      )
                    : await join(gamePath, relative);

                return {
                    from: newFile,
                    to,
                    name: await basename(newFile),
                    own: ownFiles.includes(relative),
                };
            }),
        );

        log.add(`Začátek kopírování souborů (${items.length})`);

        try {
            const warnings = await invoke<string[]>('install_files', {
                items,
                base: gamePath,
            });
            log.add('Soubory byly zkopírovány');
            items.forEach((item) =>
                jsonLog.push(`[OK] Soubor ${item.name} byl zkopírován`),
            );
            warnings.forEach((warning) => jsonLog.push(`[WARN] ${warning}`));
        } catch (e) {
            const err = e as InstallFilesError;
            const name = await basename(err.to);

            fail(
                err.error.includes('os error 32') ? (
                    <>
                        Soubor {name} používá jiný proces -{' '}
                        <b>zavřete hru a zkuste to znovu</b>
                    </>
                ) : (
                    `Chyba při kopírování souboru ${name} - ${err.error}`
                ),
                `Chyba při kopírování souboru ${name} - ${err.error}`,
                filesReason(err.error),
            );
            jsonLog.push(`[ERROR] from: ${err.from} to: ${err.to}`);

            if (err.rollback_failed.length) {
                filesBroken = true;
                log.add(
                    <b>
                        Některé soubory se nepodařilo vrátit, ověřte soubory hry
                        v launcheru
                    </b>,
                );
                jsonLog.push(
                    `[ERROR] Nepodařilo se vrátit: ${err.rollback_failed.join(', ')}`,
                );
            } else {
                log.add('Hra zůstala v původním stavu');
            }
        }
    }

    if (patchFiles.length) {
        try {
            await invoke('delete_temps', { folder: zipFolder });
            log.add('Patch soubory byly smazány');
            jsonLog.push('[OK] Patch soubory byly smazány');
        } catch (err) {
            log.add(`Chyba při mazání - ${err}`);
            jsonLog.push(`[WARN] Chyba při mazání - ${err}`);
        }
    }

    if (error) {
        log.add('Instalace skončila s chybou');
        jsonLog.push('[ERROR] Instalace skončila s chybou');

        try {
            await sendLog(ctx, jsonLog, false);
            log.add('Chyba byla odeslána');
        } catch (err) {
            log.add(`Chyba při odesílání chyby - ${err}`);
        }

        return { status: 'error', revertedToOriginal, reason, filesBroken };
    }

    jsonLog.push('[OK] Instalace byla dokončena');

    if (ctx.gameVersion !== 'patched') {
        try {
            await sendLog(ctx, jsonLog, true);
        } catch (err) {
            log.add(`Chyba při odesílání instalace - ${err}`);
        }
    }

    return { status: 'done' };
}

export async function uninstallPatch(
    ctx: Omit<InstallContext, 'gameVersion' | 'onProgress' | 'signal'> & {
        installedVersion: string | undefined;
    },
): Promise<boolean> {
    const { game, gamePath, log } = ctx;
    const selected = game.patches[ctx.patchOffset];

    if (!ctx.isBackup && selected.files[0]?.old !== undefined) {
        log.add('Hra nemá zálohu');
        log.add('Nelze odinstalovat.');

        return false;
    }

    const patch =
        game.patches.find((p) => p.version === ctx.installedVersion) ??
        selected;
    let error = false;

    await Promise.all(
        patch.files.map(async (file) => {
            if (file.old) {
                const backup = await join(
                    gamePath,
                    `${normalizePath(file.path)}.backup`,
                );
                debugPrint(`[uninstall] Renewing file: ${backup}`);

                try {
                    await invoke('backup_renew', { path: backup, base: gamePath });
                    log.add(`Soubor ${file.patch} byl obnoven`);
                } catch (err) {
                    log.add(`Soubor ${file.patch} nelze obnovit - ${err}`);
                    error = true;
                }

                return;
            }

            const path = await patchFilePath(gamePath, patch, file);
            const name = await basename(path);
            const backup = `${path}.backup`;

            // A copied file that replaced a game file: restore that one
            if (await fileExists(backup)) {
                try {
                    await invoke('backup_renew', { path: backup, base: gamePath });
                    log.add(`Soubor ${name} byl obnoven`);
                } catch (err) {
                    log.add(`Soubor ${name} nelze obnovit - ${err}`);
                    error = true;
                }

                return;
            }

            try {
                await invoke('delete_file', { path, base: gamePath });
                log.add(`Soubor ${name} byl smazán`);
            } catch (err) {
                log.add(`Soubor ${name} nelze smazat - ${err}`);
                error = true;
            }
        }),
    );

    log.add(
        error ? 'Odinstalace skončila s chybou' : 'Odinstalace byla dokončena',
    );

    return !error;
}
