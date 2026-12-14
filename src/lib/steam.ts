import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import * as VDF from 'vdf-parser';
import { debugPrint } from '@/lib/config';
import { normalizePath } from '@/lib/game-files';

const STORE_APP = /https?:\/\/store\.steampowered\.com\/app\/(\d+)/;

export function steamAppId(url: string): string | null {
    return url.match(STORE_APP)?.[1] ?? null;
}

export function isSteamLink(link: string): boolean {
    return /^(https?:)?\/\/store\.steampowered\.com/.test(link);
}

export function steamCapsuleUrl(appId: string): string {
    return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/capsule_231x87.jpg`;
}

export function loadSteamHeroUrl(storeUrl: string): Promise<string | null> {
    const url = `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${steamAppId(storeUrl)}/library_hero.jpg`;

    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(url);
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

type LibraryFolders = {
    libraryfolders: Record<
        string,
        { path?: string; apps?: Record<string, unknown> } | string
    >;
};

export async function findSteamGamePath(
    storeUrl: string,
    folder: string,
): Promise<string | null> {
    const id = steamAppId(storeUrl);

    if (!id) {
        return null;
    }

    try {
        const vdf = await invoke<string>('get_steam_vdf');
        const parsed = VDF.parse(vdf) as LibraryFolders;
        const library = Object.values(parsed.libraryfolders).find(
            (lib) => typeof lib === 'object' && lib.apps?.[id],
        );

        if (typeof library !== 'object' || !library.path) {
            return null;
        }

        const base = library.path.replaceAll('\\\\', '\\');

        return normalizePath(`${base}\\steamapps\\common\\${folder}`);
    } catch (e) {
        debugPrint('[steam] Could not read libraryfolders.vdf:', e);

        return null;
    }
}

export async function openStoreLink(link: string) {
    let url = link;
    const steamInstalled = await invoke('steam_is_installed').then(
        () => true,
        () => false,
    );
    const id = steamAppId(link);

    if (steamInstalled && id) {
        url = `steam://advertise/${id}`;
    }

    await openUrl(url);
}
