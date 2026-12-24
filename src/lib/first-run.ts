const FIRST_RUN_KEY = 'first-run';
// written by versions that didn't save the first run yet
const OLDER_KEYS = ['last', 'installed_patches'];
const DAY = 24 * 60 * 60 * 1000;

function loadFirstRun(): number {
    const saved = Number(localStorage.getItem(FIRST_RUN_KEY) ?? NaN);

    if (!Number.isNaN(saved)) {
        return saved;
    }

    const isOlderUser = OLDER_KEYS.some((key) => localStorage.getItem(key) !== null);
    const firstRun = isOlderUser ? 0 : Date.now();
    localStorage.setItem(FIRST_RUN_KEY, String(firstRun));

    return firstRun;
}

const firstRun = loadFirstRun();

export function daysSinceFirstRun(): number {
    return (Date.now() - firstRun) / DAY;
}
