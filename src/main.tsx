import { openUrl } from '@tauri-apps/plugin-opener';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '@/assets/logo.png';
import { App } from '@/app';
import { restoreMissingPointerEvents } from '@/lib/pointer-fix';
import { initTheme } from '@/lib/theme';
import '@/css/app.css';

document.addEventListener('contextmenu', (e) => e.preventDefault());
const isEditable = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : (target as Node | null)?.parentElement;

    return !!el?.closest('input, textarea, [contenteditable="true"]');
};

document.addEventListener('selectstart', (e) => {
    if (!isEditable(e.target)) {
        e.preventDefault();
    }
});
document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    if (e.ctrlKey && key === 'a' && !isEditable(e.target)) {
        e.preventDefault();
    }

    if (
        e.key === 'F5' ||
        (e.ctrlKey && ['r', 'p', 'u', 'j', 'g', 'f'].includes(key)) ||
        (e.ctrlKey && e.shiftKey && key === 's')
    ) {
        e.preventDefault();
    }
});

document.addEventListener(
    'error',
    (e) => {
        if (e.target instanceof HTMLImageElement && !e.target.src.endsWith(logo)) {
            e.target.src = logo;
        }
    },
    true,
);

document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.('a[href]');

    if (link instanceof HTMLAnchorElement && /^https?:/.test(link.href)) {
        e.preventDefault();
        openUrl(link.href);
    }
}, true);

restoreMissingPointerEvents();
initTheme();

createRoot(document.getElementById('app')!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
