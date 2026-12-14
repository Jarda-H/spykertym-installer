import { ProgressBar } from '@heroui/react';
import type { DownloadState } from '@/lib/download';
import { formatRemaining, formatSize } from '@/lib/format';

export function downloadDetail(state: DownloadState): string | null {
    if (!state.downloaded) {
        return null;
    }

    const size =
        state.total > 0
            ? `${formatSize(state.downloaded)} z ${formatSize(state.total)}`
            : formatSize(state.downloaded);

    return state.speed === null
        ? size
        : `${size} (${formatSize(state.speed)}/s)`;
}

export function downloadRemaining(state: DownloadState): string | null {
    if (!state.total || state.speed === null || state.percentage === 100) {
        return null;
    }

    return state.speed > 0
        ? formatRemaining((state.total - state.downloaded) / state.speed)
        : 'Čeká se na data ze serveru';
}

export function TaskProgress({
    label,
    percent = null,
}: {
    label: string;
    percent?: number | null;
}) {
    return (
        <ProgressBar
            aria-label={label}
            value={percent ?? 0}
            isIndeterminate={percent === null}
        >
            <span data-slot="label">{label}</span>
            {percent !== null && (
                <ProgressBar.Output>{Math.round(percent)} %</ProgressBar.Output>
            )}
            <ProgressBar.Track>
                <ProgressBar.Fill />
            </ProgressBar.Track>
        </ProgressBar>
    );
}
