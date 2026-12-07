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
import {
    getInstalledPatch,
    removeInstalledPatch,
    saveInstalledPatch,
} from '@/lib/installed-patches';
import { findSteamGamePath, loadSteamHeroUrl } from '@/lib/steam';

export type GameState = ReturnType<typeof useGame>;

export function useGame(
    gameId: string | null,
    onError: (message: string) => void,
) {
    const [game, setGame] = useState<Game | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loadingText, setLoadingText] = useState('');
    const [heroUrl, setHeroUrl] = useState<string | null>(null);
    const [gamePath, setGamePath] = useState('');
    const [folder, setFolder] = useState<FolderState>(EMPTY_FOLDER_STATE);
    const [pathLoading, setPathLoading] = useState(false);
    // Only the latest load / folder check may set the state.
    const run = useRef(0);

    const applyFolderState = (id: string, g: Game, path: string, state: FolderState) => {
        setFolder(state);

        if (state.gameVersion === 'patched') {
            saveInstalledPatch({
                game: id,
                version: g.patches[state.installedPatch].version,
                path,
            });
        }
    };

    useEffect(() => {
        if (!gameId) {
            return;
        }

        const current = ++run.current;
        const isCurrent = () => current === run.current;

        setLoading(true);
        setLoadingText('Získávání dat o hře');
        setNotFound(false);
        setHeroUrl(null);
        setGamePath('');
        setFolder(EMPTY_FOLDER_STATE);
        setPathLoading(false);

        (async () => {
            let data: Game | undefined;

            try {
                data = (await api.game(gameId)).game;
            } catch (e) {
                if (isCurrent()) {
                    setLoading(false);
                    onError(e instanceof ApiError ? STRINGS.server_error : String(e));
                }

                return;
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
                    (url) => isCurrent() && setHeroUrl(url),
                );
            }

            let path = getInstalledPatch(gameId)?.path ?? '';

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

            if (path) {
                const state = await detectFolderState(data, path, 0, (text) =>
                    isCurrent() && setLoadingText(text),
                );

                if (!isCurrent()) {
                    return;
                }

                applyFolderState(gameId, data, path, state);
            }

            setLoading(false);
        })();
    }, [gameId]);

    const changePath = async (path: string) => {
        if (!game || !gameId) {
            return;
        }

        const current = ++run.current;
        setGamePath(path);
        setPathLoading(true);
        debugPrint(`[path] ${path}`);
        const state = await detectFolderState(game, path, folder.patchOffset);

        if (current === run.current) {
            applyFolderState(gameId, game, path, state);
            setPathLoading(false);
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
    };

    const { gameVersion, installedPatch, usablePatches } = folder;
    const patches = game?.patches ?? [];
    const installedVersion = patches[installedPatch]?.version;

    return {
        gameId,
        game,
        notFound,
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
        changePath,
        selectPatch,
        markInstalled,
        markUninstalled,
    };
}
