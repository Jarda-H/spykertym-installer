import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

const STORE_APP = /^(?:https?:)?\/\/store\.steampowered\.com\/app\/(\d+)/;

export function steamAppId(url: string): string | null {
    return url.match(STORE_APP)?.[1] ?? null;
}

export function verifySteamGame(appId: string) {
    return openUrl(`steam://validate/${appId}`);
}

export function isSteamLink(link: string): boolean {
    return /^(https?:)?\/\/store\.steampowered\.com/.test(link);
}

function steamCapsuleUrl(appId: string): string {
    return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/capsule_231x87.jpg`;
}

export function gameIcon(icon: string): string {
    return Number.isNaN(Number(icon)) ? icon : steamCapsuleUrl(icon);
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
