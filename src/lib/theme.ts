export type Theme = 'light' | 'dark' | 'system';

const THEME_KEY = 'theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function getTheme(): Theme {
    const saved = localStorage.getItem(THEME_KEY);

    if (saved === 'light' || saved === 'dark') {
        return saved;
    }

    return 'system';
}

function applyTheme(theme: Theme) {
    let resolved: 'light' | 'dark';

    if (theme === 'system') {
        resolved = systemDark.matches ? 'dark' : 'light';
    } else {
        resolved = theme;
    }

    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
}

export function setTheme(theme: Theme) {
    if (theme === 'system') {
        localStorage.removeItem(THEME_KEY);
    } else {
        localStorage.setItem(THEME_KEY, theme);
    }

    applyTheme(theme);
}

export function initTheme() {
    applyTheme(getTheme());

    systemDark.addEventListener('change', () => {
        if (getTheme() === 'system') {
            applyTheme('system');
        }
    });
}
