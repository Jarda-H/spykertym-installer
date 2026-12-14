import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type DownloadEvent = {
    percentage: number;
    downloaded: number;
    total: number;
};

export type DownloadState = {
    percentage: number | null;
    downloaded: number;
    total: number;
    speed: number | null;
};

export const EMPTY_DOWNLOAD: DownloadState = {
    percentage: null,
    downloaded: 0,
    total: 0,
    speed: null,
};

const SPEED_WINDOW = 10_000;
const SPEED_MIN_TIME = 2_000;

function speedMeter() {
    const samples: { time: number; bytes: number }[] = [];

    return (bytes: number): number | null => {
        const time = performance.now();
        samples.push({ time, bytes });

        while (time - samples[0].time > SPEED_WINDOW) {
            samples.shift();
        }

        const elapsed = time - samples[0].time;

        return elapsed < SPEED_MIN_TIME
            ? null
            : ((bytes - samples[0].bytes) / elapsed) * 1000;
    };
}

export async function runDownload(
    command: 'download' | 'update_the_app',
    args: Record<string, string>,
    signal: AbortSignal,
    onProgress: (state: DownloadState) => void,
): Promise<number> {
    let last = null as DownloadEvent | null;
    const unlisten = await listen<DownloadEvent>('download:progress', (event) => {
        last = event.payload;
    });
    const measureSpeed = speedMeter();
    const interval = setInterval(() => {
        if (last) {
            onProgress({
                percentage: last.total > 0 ? Math.min(last.percentage, 100) : null,
                downloaded: last.downloaded,
                total: last.total,
                speed: measureSpeed(last.downloaded),
            });
        }
    }, 500);
    const cancel = () => void invoke('cancel_download');
    signal.addEventListener('abort', cancel);

    try {
        signal.throwIfAborted();
        await invoke(command, args);
        signal.throwIfAborted();

        return last?.downloaded ?? 0;
    } finally {
        signal.removeEventListener('abort', cancel);
        clearInterval(interval);
        unlisten();
    }
}
