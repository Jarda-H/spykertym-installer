import { useEffect, useRef, useState } from 'react';
import type { Game } from '@/lib/api';
import { api, ApiError, serverUrl } from '@/lib/api';
import { debugPrint, STRINGS } from '@/lib/config';
import type { FolderState } from '@/lib/game-files';
import {
    clearMd5Cache,
    detectFolderState,
    EMPTY_FOLDER_STATE,
} from '@/lib/game-files';
import { offlineCache } from '@/lib/offline-cache';
import {
    getInstalledPatch,
    getSavedPath,
    markPatchMissing,
    removeInstalledPatch,
    saveInstalledPatch,
} from '@/lib/installed-patches';
import { findSteamGamePath, loadSteamHeroUrl } from '@/lib/steam';

const PATH_TYPING_DELAY = 400;

export type GameState = ReturnType<typeof useGame>;

export function useGame(
    gameId: string | null,
    onError: (message: string) => void,
) {
    const [game, setGame] = useState<Game | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [needsReload, setNeedsReload] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [loading, setLoading] = useState(false);
    const [loadingText, setLoadingText] = useState('');
    const [heroUrl, setHeroUrl] = useState<string | null>(null);
    const [gamePath, setGamePath] = useState('');
    const [folder, setFolder] = useState<FolderState>(EMPTY_FOLDER_STATE);
    const [pathLoading, setPathLoading] = useState(false);
    // Only the latest load / folder check may set the state.
    const run = useRef(0);
    const checkedPath = useRef<string | null>(null);

    const applyFolderState = (id: string, g: Game, path: string, state: FolderState) => {
        setFolder(state);

        if (state.gameVersion === 'patched') {
            saveInstalledPatch({
                game: id,
                version: g.patches[state.installedPatch].version,
                path,
            });
            offlineCache.saveGame(id, g);
        }
    };

    useEffect(() => {
        if (!gameId) {
            return;
        }

        const current = ++run.current;
        const isCurrent = () => current === run.current;
        let sameGame = true;

        setLoading(true);
        setLoadingText('Získávání dat o hře');
        setNotFound(false);
        setLoadFailed(false);
        setHeroUrl(null);
        setGamePath('');
        setFolder(EMPTY_FOLDER_STATE);
        setPathLoading(false);
        checkedPath.current = null;

        (async () => {
            let data: Game | undefined;

            try {
                data = await api.game(gameId);

                if (isCurrent()) {
                    setNeedsReload(false);
                }
            } catch (e) {
                if (!isCurrent()) {
                    return;
                }

                const offline = !navigator.onLine;
                setNeedsReload(offline);
                data = offline
                    ? (offlineCache.game(gameId) ?? undefined)
                    : undefined;

                if (!data) {
                    setGame(null);
                    setLoadFailed(true);
                    setLoading(false);

                    if (!offline) {
                        onError(
                            e instanceof ApiError
                                ? STRINGS.server_error
                                : String(e),
                        );
                    }

                    return;
                }
            }

            if (!isCurrent()) {
                return;
            }

            if (!data) {
                setGame(null);
                setNotFound(true);
                setLoading(false);

                return;
            }

            setGame(data);

            if (data.banner_url) {
                setHeroUrl(serverUrl(data.banner_url));
            } else {
                loadSteamHeroUrl(data.steam).then(
                    (url) => sameGame && setHeroUrl(url),
                );
            }

            const savedPath = getSavedPath(gameId);
            let path = savedPath ?? '';

            if (!path && data.patches.length) {
                path =
                    (await findSteamGamePath(
                        data.steam,
                        data.patches[0].folder,
                    )) ?? '';
            }

            if (!isCurrent()) {
                return;
            }

            setGamePath(path);
            setLoading(false);

            if (!savedPath) {
                return;
            }

            setPathLoading(true);
            const state = await detectFolderState(data, savedPath, 0);

            if (!isCurrent()) {
                return;
            }

            checkedPath.current = savedPath;
            applyFolderState(gameId, data, savedPath, state);
            setPathLoading(false);

            if (state.gameVersion !== 'patched') {
                markPatchMissing(gameId);
            }
        })();

        return () => {
            sameGame = false;
        };
    }, [gameId, attempt]);

    const changePath = async (
        path: string,
        { delay = 0, selectNewest = false } = {},
    ) => {
        if (!game || !gameId) {
            return;
        }

        const current = ++run.current;
        setGamePath(path);
        setPathLoading(true);
        setLoadingText('');

        if (delay) {
            await new Promise((resolve) => setTimeout(resolve, delay));

            if (current !== run.current) {
                return;
            }
        }

        debugPrint(`[path] ${path}`);
        const state = await detectFolderState(
            game,
            path,
            folder.patchOffset,
            (text) => current === run.current && setLoadingText(text),
        );

        if (current === run.current) {
            checkedPath.current = path;
            applyFolderState(
                gameId,
                game,
                path,
                selectNewest && state.gameVersion === 'patched'
                    ? { ...state, patchOffset: state.usablePatches[0] }
                    : state,
            );
            setPathLoading(false);
        }
    };

    const checkFolder = () => {
        if (gamePath && !pathLoading && checkedPath.current !== gamePath) {
            changePath(gamePath, { selectNewest: true });
        }
    };

    const selectPatch = (patchOffset: number) =>
        setFolder((state) => ({ ...state, patchOffset }));

    const markInstalled = () => {
        if (!game || !gameId) {
            return;
        }

        clearMd5Cache();
        setFolder((state) => ({
            ...state,
            isFolderOk: true,
            isBackup: true,
            gameVersion: 'patched',
            installedPatch: state.patchOffset,
        }));
        saveInstalledPatch({
            game: gameId,
            version: game.patches[folder.patchOffset].version,
            path: gamePath,
        });
        offlineCache.saveGame(gameId, game);
    };

    const markUninstalled = () => {
        if (!gameId) {
            return;
        }

        clearMd5Cache();
        setFolder((state) => ({
            ...state,
            isBackup: false,
            gameVersion: 'original',
            installedPatch: -1,
        }));
        removeInstalledPatch(gameId);
        offlineCache.removeGame(gameId);
    };

    const { gameVersion, installedPatch, usablePatches } = folder;
    const patches = game?.patches ?? [];
    const installedVersion = patches[installedPatch]?.version;

    return {
        gameId,
        game,
        notFound,
        loadFailed,
        needsReload,
        loading,
        loadingText,
        heroUrl,
        gamePath,
        folder,
        pathLoading,
        isInstalled: gameId !== null && getInstalledPatch(gameId) !== undefined,
        installedVersion,
        isUpdateAvailable:
            gameVersion === 'patched' &&
            patches[usablePatches[0]]?.version !== installedVersion,
        reload: () => setAttempt((n) => n + 1),
        checkFolder,
        changePath,
        typePath: (path: string) => changePath(path, { delay: PATH_TYPING_DELAY }),
        selectPatch,
        markInstalled,
        markUninstalled,
    };
}
