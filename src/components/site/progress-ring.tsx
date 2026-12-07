import { ProgressCircle } from '@heroui/react';
import { useCountUpOnView } from '@/hooks/use-count-up-on-view';
import { cn } from '@/lib/utils';

export function ProgressRing({
    percent,
    label,
    className,
    textClassName,
    animated = false,
}: {
    percent: number;
    label: string;
    className?: string;
    textClassName?: string;
    animated?: boolean;
}) {
    const target = Math.max(0, Math.min(100, percent));
    const [ref, value] = useCountUpOnView<HTMLDivElement>(target, {
        enabled: animated,
    });

    return (
        <div ref={ref} className={cn('relative size-24 shrink-0', className)}>
            <ProgressCircle
                aria-label={label}
                value={value}
                color={target >= 100 ? 'success' : 'accent'}
                className="size-full"
            >
                <ProgressCircle.Track className="size-full">
                    <ProgressCircle.TrackCircle />
                    <ProgressCircle.FillCircle
                        className={cn(animated && 'transition-none!')}
                    />
                </ProgressCircle.Track>
            </ProgressCircle>
            <span
                className={cn(
                    'absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums',
                    textClassName,
                )}
            >
                {value} %
            </span>
        </div>
    );
}
