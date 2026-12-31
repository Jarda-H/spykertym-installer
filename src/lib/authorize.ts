import { cancel, onUrl, start } from '@fabianlars/tauri-plugin-oauth';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { API_ENDPOINT } from '@/lib/config';

const TIMEOUT = 10 * 60 * 1000;

const CALLBACK_PAGE = `<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><title>Spykertym Installer</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#111;color:#eee;text-align:center}p{color:#aaa}</style>
</head><body><div><h1 id="title">Přihlášení dokončeno</h1><p id="text">Můžete se vrátit do instalátoru a toto okno zavřít.</p></div>
<script>
const error = new URLSearchParams(location.search).get('error');
if (error) {
    document.getElementById('title').textContent = error === 'access_denied' ? 'Přístup zamítnut' : 'Přihlášení se nezdařilo';
    document.getElementById('text').textContent = 'Instalátor nebyl přihlášen. Toto okno můžete zavřít.';
}
</script></body></html>`;

function base64url(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
}

function randomString(bytes: number): string {
    return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

    return base64url(new Uint8Array(hash));
}

let abort: ((error: Error) => void) | null = null;
let consentUrl: string | null = null;

export function cancelAuthorize() {
    abort?.(new Error('Přihlášení bylo zrušeno.'));
}

export async function reopenAuthorize() {
    if (consentUrl) {
        await openUrl(consentUrl);
    }
}

export async function authorize(): Promise<{ code: string; codeVerifier: string }> {
    cancelAuthorize();

    const codeVerifier = randomString(32);
    const state = randomString(16);
    const port = await start({ response: CALLBACK_PAGE });
    let unlisten: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        const url = await new Promise<URL>((resolve, reject) => {
            abort = reject;
            timer = setTimeout(
                () => reject(new Error('Vypršel čas na přihlášení, zkuste to znovu.')),
                TIMEOUT,
            );

            (async () => {
                // The plugin stops after the first URL it reports.
                unlisten = await onUrl((received) => resolve(new URL(received)));

                const consent = new URL(`${API_ENDPOINT}login`);
                consent.search = new URLSearchParams({
                    code_challenge: await sha256(codeVerifier),
                    code_challenge_method: 'S256',
                    redirect_uri: `http://127.0.0.1:${port}/callback`,
                    state,
                }).toString();

                consentUrl = consent.toString();
                await openUrl(consentUrl);
            })().catch((e) =>
                reject(new Error(`Nepodařilo se otevřít prohlížeč: ${e}`)),
            );
        });

        const window = getCurrentWindow();
        window.unminimize().then(() => window.setFocus()).catch(() => { });

        if (
            url.pathname !== '/callback' ||
            url.searchParams.get('state') !== state
        ) {
            throw new Error('Neplatná odpověď z prohlížeče, zkuste to znovu.');
        }

        const error = url.searchParams.get('error');

        if (error) {
            throw new Error(
                error === 'access_denied'
                    ? 'Přístup byl zamítnut.'
                    : `Přihlášení se nezdařilo: ${error}`,
            );
        }

        const code = url.searchParams.get('code');

        if (!code) {
            throw new Error('Prohlížeč nevrátil přihlašovací kód.');
        }

        return { code, codeVerifier };
    } finally {
        abort = null;
        consentUrl = null;
        clearTimeout(timer);
        unlisten?.();
        cancel(port).catch(() => { });
    }
}
