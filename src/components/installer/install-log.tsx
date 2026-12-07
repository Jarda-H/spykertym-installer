import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function InstallLog({
    lines,
    className,
}: {
    lines: ReactNode[];
    className?: string;
}) {
    const ref = useRef<HTMLOListElement>(null);

    useEffect(() => {
        const el = ref.current;

        if (el) {
            el.scrollTop = el.scrollHeight;
        }
    }, [lines]);

    return (
        <ol
            ref={ref}
            aria-live="polite"
            className={cn(
                'max-h-64 space-y-1 overflow-y-auto rounded-2xl bg-surface-secondary p-4 font-mono text-xs leading-relaxed text-muted',
                className,
            )}
        >
            {lines.map((line, i) => (
                <li
                    key={i}
                    className={cn(i === lines.length - 1 && 'text-foreground')}
                >
                    {line}
                </li>
            ))}
        </ol>
    );
}
