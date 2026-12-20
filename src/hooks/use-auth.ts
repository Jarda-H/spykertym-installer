import { invoke } from '@tauri-apps/api/core';
import { hostname } from '@tauri-apps/plugin-os';
import { useEffect, useSyncExternalStore } from 'react';
import {
    clientHeaders,
    getAuthToken,
    getAuthTokenVersion,
    setAuthToken,
    subscribeAuthToken,
} from '@/lib/api';
import { authorize, cancelAuthorize } from '@/lib/authorize';
import { API_ENDPOINT } from '@/lib/config';

export type User = {
    id: number | string;
    name: string;
    avatar?: string | null;
};

type AuthState = {
    user: User | null;
    pending: boolean;
};

const USER_KEY = 'auth_user';

function cachedUser(): User | null {
    try {
        return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as User | null;
    } catch {
        return null;
    }
}

let state: AuthState = { user: cachedUser(), pending: false };
let checked = false;
const listeners = new Set<() => void>();

function update(next: Partial<AuthState>) {
    state = { ...state, ...next };

    if ('user' in next) {
        if (state.user) {
            localStorage.setItem(USER_KEY, JSON.stringify(state.user));
        } else {
            localStorage.removeItem(USER_KEY);
        }
    }

    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

async function authFetch(
    path: string,
    token: string | null,
    init: RequestInit = {},
) {
    return fetch(API_ENDPOINT + path, {
        ...init,
        headers: {
            Accept: 'application/json',
            ...(await clientHeaders()),
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...init.headers,
        },
    });
}

function saveToken(token: string | null) {
    setAuthToken(token);
    (token
        ? invoke('token_set', { key: API_ENDPOINT, token })
        : invoke('token_delete', { key: API_ENDPOINT })
    ).catch((e) => console.error('Token nelze uložit do klíčenky:', e));
}

async function refresh() {
    const token = await getAuthToken();

    if (!token) {
        update({ user: null });

        return;
    }

    try {
        const response = await authFetch('auth/user', token);

        if (response.status === 401 || response.status === 403) {
            saveToken(null);
            update({ user: null });

            return;
        }

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const body = (await response.json()) as { user?: User } & User;
        update({ user: body.user ?? body });
    } catch (e) {
        console.error('Chyba při ověření přihlášení:', e);
    }
}

async function exchangeCode(code: string, codeVerifier: string) {
    let response: Response;

    try {
        response = await authFetch('auth/token', null, {
            method: 'POST',
            body: JSON.stringify({
                code,
                code_verifier: codeVerifier,
                device_name: (await hostname()) ?? undefined,
            }),
        });
    } catch {
        throw new Error('Nepodařilo se spojit se serverem.');
    }

    const body = (await response.json().catch(() => ({}))) as {
        token?: string;
        user?: User;
        error?: string;
        message?: string;
    };

    if (body.error === 'invalid_grant') {
        throw new Error(
            'Přihlašovací kód je neplatný nebo vypršel. Zkuste se přihlásit znovu.',
        );
    }

    if (!response.ok || !body.token || !body.user) {
        throw new Error(body.message ?? `Server odpověděl chybou ${response.status}.`);
    }

    return { token: body.token, user: body.user };
}

let cancelled = false;

export async function login(): Promise<string | null> {
    cancelled = false;
    update({ pending: true });

    try {
        const { code, codeVerifier } = await authorize();
        const { token, user } = await exchangeCode(code, codeVerifier);
        saveToken(token);
        update({ user, pending: false });

        return null;
    } catch (e) {
        update({ pending: false });

        return cancelled ? null : e instanceof Error ? e.message : String(e);
    }
}

export function cancelLogin() {
    cancelled = true;
    cancelAuthorize();
}

export async function logout() {
    const token = await getAuthToken();
    saveToken(null);
    update({ user: null });

    if (token) {
        authFetch('auth/token', token, { method: 'DELETE' }).catch((e) =>
            console.error('Chyba při odhlášení:', e),
        );
    }
}

export function useAuthVersion(): number {
    return useSyncExternalStore(subscribeAuthToken, getAuthTokenVersion);
}

export function useAuth(): AuthState {
    useEffect(() => {
        if (!checked) {
            checked = true;
            refresh();
        }
    }, []);

    return useSyncExternalStore(subscribe, () => state);
}
