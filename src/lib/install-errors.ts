const CHECK_CONNECTION =
    'Zkontrolujte připojení k internetu, případně VPN nebo antivirus, a zkuste to znovu.';

// errors caused by the computer, they can happen in any step
function systemReason(error: string): string | null {
    if (/os error (28|112)\b/.test(error)) {
        return 'Na disku není dost místa. Uvolněte ho a zkuste to znovu.';
    }

    if (/os error (32|33)\b/.test(error)) {
        return 'Soubory používá jiný program. Zavřete hru a zkuste to znovu.';
    }

    if (/os error (5|13)\b/.test(error)) {
        return 'Instalátor nemá přístup k souborům. Spusťte ho jako administrátor, případně zkontrolujte antivirus.';
    }

    return null;
}

export function downloadReason(error: string): string {
    if (error.startsWith('Nepodařilo se stáhnout soubor')) {
        return `Nepodařilo se připojit k serveru. ${CHECK_CONNECTION}`;
    }

    if (error.startsWith('Chyba při stahování')) {
        return `Stahování se přerušilo. ${CHECK_CONNECTION}`;
    }

    if (error.startsWith('Server vrátil chybu')) {
        return 'Češtinu teď nejde ze serveru stáhnout. Zkuste to prosím později.';
    }

    return systemReason(error) ?? 'Češtinu se nepodařilo stáhnout.';
}

export function unzipReason(error: string): string {
    return (
        systemReason(error) ??
        'Stažený soubor se nepodařilo rozbalit. Zkuste to znovu.'
    );
}

export function filesReason(error: string): string {
    if (error === 'wrong source') {
        return 'Soubory hry nejsou v původním stavu. Ověřte je v launcheru a zkuste to znovu.';
    }

    return systemReason(error) ?? 'Soubory hry se nepodařilo upravit.';
}
