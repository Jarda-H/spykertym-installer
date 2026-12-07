const TIME_ZONE = 'Europe/Prague';

const dateTimeFormatter = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
});

export function formatDateTime(value: string | null | undefined): string {
    return value ? dateTimeFormatter.format(new Date(value)) : '';
}
