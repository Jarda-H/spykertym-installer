export const IS_PROD = process.env.NODE_ENV === 'production';

const PROD_ENDPOINT = 'https://spykertym.cz/app/';
const LOCAL_ENDPOINT = 'http://localhost:8000/app/';

export const API_MODE_KEY = 'api_mode';

export const API_ENDPOINT =
    IS_PROD || localStorage.getItem(API_MODE_KEY) === 'prod'
        ? PROD_ENDPOINT
        : LOCAL_ENDPOINT;

export const RELEASES_URL =
    'https://github.com/Jarda-H/spykertym-installer/releases';
export const CONTACT_URL = 'https://spykertym.cz/kontakt';
export const REPORT_URL = 'https://spykertym.cz/nahlasit-chybu';
export const PROFILE_URL = 'https://spykertym.cz/profil';

export const STRINGS = {
    server_error: 'Chyba na straně serveru, zkuste to prosím později.',
    steam_open_error: 'Nepodařilo se otevřít Steam.',
    offline: 'Jste offline. Instalace a aktualizace budou dostupné po připojení k internetu.',
    server_down: 'Server Spyker Týmu je teď nedostupný. Nainstalované češtiny můžete dál používat i odinstalovat.',
};

export function debugPrint(...args: unknown[]) {
    if (!IS_PROD) {
        console.log(...args);
    }
}
