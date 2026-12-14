import { Spinner } from '@heroui/react';
import { Circle, CircleCheck } from 'lucide-react';
import {
    downloadDetail,
    downloadRemaining,
    TaskProgress,
} from '@/components/installer/task-progress';
import type { InstallProgress as Progress } from '@/lib/install';
import { cn } from '@/lib/utils';

const STEPS: { phase: Progress['phase']; label: string }[] = [
    { phase: 'check', label: 'Kontrola souborů' },
    { phase: 'download', label: 'Stahování češtiny' },
    { phase: 'apply', label: 'Úprava souborů hry' },
];

function percentage(progress: Progress): number | null {
    if (progress.phase === 'download') {
        return progress.percentage;
    }

    if (progress.phase === 'apply' && progress.total) {
        return (progress.done / progress.total) * 100;
    }

    return null;
}

function detail(progress: Progress): string | null {
    if (progress.phase === 'download') {
        return downloadDetail(progress);
    }

    return progress.phase === 'apply' && progress.total
        ? `${progress.done} z ${progress.total}`
        : null;
}

export function InstallProgress({ progress }: { progress: Progress }) {
    const current = STEPS.findIndex((step) => step.phase === progress.phase);
    const label =
        (progress.phase === 'download' && downloadRemaining(progress)) ||
        STEPS[current].label;

    return (
        <div className="space-y-5">
            <TaskProgress
                key={progress.phase}
                label={label}
                percent={percentage(progress)}
            />

            <ol className="space-y-3 text-sm">
                {STEPS.map((step, index) => (
                    <li
                        key={step.phase}
                        aria-current={index === current ? 'step' : undefined}
                        className={cn(
                            'flex items-center gap-3',
                            index === current ? 'font-medium' : 'text-muted',
                        )}
                    >
                        <span className="flex size-5 shrink-0 items-center justify-center">
                            {index < current ? (
                                <CircleCheck className="size-5 text-success" />
                            ) : index === current ? (
                                <Spinner size="sm" />
                            ) : (
                                <Circle className="size-5" />
                            )}
                        </span>
                        {step.label}
                        {index === current && (
                            <span className="ml-auto font-normal text-muted tabular-nums">
                                {detail(progress)}
                            </span>
                        )}
                    </li>
                ))}
            </ol>
        </div>
    );
}
