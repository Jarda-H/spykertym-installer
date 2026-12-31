const TIME_ZONE = 'Europe/Prague';

const UNITS = ['B', 'KB', 'MB', 'GB'];

export function formatSize(bytes: number): string {
    let value = bytes;
    let unit = 0;

    while (value >= 1000 && unit < UNITS.length - 1) {
        value /= 1024;
        unit++;
    }

    return `${value.toLocaleString('cs-CZ', { maximumFractionDigits: value < 100 && unit > 1 ? 1 : 0 })} ${UNITS[unit]}`;
}

export function formatRemaining(seconds: number): string {
    const minutes = Math.round(seconds / 60);

    if (minutes < 1) {
        return 'Zbývá méně než minuta';
    }

    if (minutes < 60) {
        return `Zbývá asi ${minutes} min`;
    }

    const rest = minutes % 60;

    return `Zbývá asi ${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

const dateTimeFormatter = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
});

export function formatDate(value: string): string {
    return dateFormatter.format(new Date(value));
}

export function formatDateTime(value: string | null | undefined): string {
    return value ? dateTimeFormatter.format(new Date(value)) : '';
}
