import { useEffect, useRef, useState } from 'react';
import type { Game } from '@/lib/api';
import { api, ApiError, serverUrl } from '@/lib/api';
import { debugPrint, STRINGS } from '@/lib/config';
import type { FolderState } from '@/lib/game-files';
import {
    detectFolderState,
    EMPTY_FOLDER_STATE,
    hasGameExe,
} from '@/lib/game-files';
import type { GameInstall } from '@/lib/game-path';
import { findGameInstalls } from '@/lib/game-path';
import { offlineCache } from '@/lib/offline-cache';
import {
    getInstalledPatch,
    getSavedPath,
    markPatchMissing,
    removeInstalledPatch,
    saveInstalledPatch,
} from '@/lib/installed-patches';
import { loadSteamHeroUrl, steamAppId } from '@/lib/steam';

const PATH_TYPING_DELAY = 400;

export type GameState = ReturnType<typeof useGame>;

function otherEditionVersion(game: Game, usablePatches: number[]) {
    return usablePatches.includes(0) ? undefined : game.patches[0]?.version;
}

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
    const [installs, setInstalls] = useState<GameInstall[]>([]);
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
                otherEditionVersion: otherEditionVersion(g, state.usablePatches),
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
        setInstalls([]);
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
            const found = await findGameInstalls(data);
            // the game may have moved since
            const path =
                savedPath && (await hasGameExe(savedPath, data))
                    ? savedPath
                    : (found[0]?.path ?? savedPath ?? '');

            if (!isCurrent()) {
                return;
            }

            setInstalls(found);
            setGamePath(path);
            setLoading(false);

            if (!savedPath) {
                return;
            }

            setPathLoading(true);
            const state = await detectFolderState(data, path, 0);

            if (!isCurrent()) {
                return;
            }

            checkedPath.current = path;
            applyFolderState(gameId, data, path, state);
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

    // the game may have been installed or moved meanwhile
    const checkFolder = async () => {
        if (!game || pathLoading) {
            return;
        }

        const current = run.current;
        const found = await findGameInstalls(game);
        const path =
            gamePath && (await hasGameExe(gamePath, game))
                ? gamePath
                : (found[0]?.path ?? gamePath);

        if (current !== run.current) {
            return;
        }

        setInstalls(found);

        if (path && (checkedPath.current !== path || !folder.isFolderOk)) {
            changePath(path, { selectNewest: true });
        }
    };

    const recheck = () => changePath(gamePath, { selectNewest: true });

    const selectInstall = (path: string) => changePath(path, { selectNewest: true });

    const selectPatch = (patchOffset: number) =>
        setFolder((state) => ({ ...state, patchOffset }));

    const markInstalled = () => {
        if (!game || !gameId) {
            return;
        }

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
            otherEditionVersion: otherEditionVersion(game, folder.usablePatches),
        });
        offlineCache.saveGame(gameId, game);
    };

    const markUninstalled = () => {
        if (!gameId) {
            return;
        }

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
    const install = installs.find(({ path }) => path === gamePath);
    const isSteamPath = /[\\/]steamapps[\\/]common[\\/]/i.test(gamePath);
    const store = install?.store ?? (isSteamPath ? 'steam' : null);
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
        installs,
        store,
        // null for games from other stores
        steamId:
            store === 'steam'
                ? (install?.steamId ?? steamAppId(game?.steam ?? ''))
                : null,
        hasUnknownFiles: folder.hasExe && !folder.isFolderOk,
        isInstalled: gameId !== null && getInstalledPatch(gameId) !== undefined,
        installedVersion,
        isUpdateAvailable:
            gameVersion === 'patched' &&
            patches[usablePatches[0]]?.version !== installedVersion,
        reload: () => setAttempt((n) => n + 1),
        checkFolder,
        selectInstall,
        recheck,
        changePath,
        typePath: (path: string) => changePath(path, { delay: PATH_TYPING_DELAY }),
        selectPatch,
        markInstalled,
        markUninstalled,
    };
}
