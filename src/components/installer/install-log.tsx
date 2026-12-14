import { Button } from '@heroui/react';
import { ChevronDown } from 'lucide-react';
import { isValidElement, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function nodeText(node: ReactNode): string {
    if (Array.isArray(node)) {
        return node.map(nodeText).join('');
    }

    if (isValidElement<{ children?: ReactNode }>(node)) {
        return nodeText(node.props.children);
    }

    return typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : '';
}

export function InstallLogDetails({ lines }: { lines: ReactNode[] }) {
    const [open, setOpen] = useState(false);

    return (
        <div className="space-y-2">
            <Button
                size="sm"
                variant="ghost"
                aria-expanded={open}
                className="text-muted"
                onPress={() => setOpen(!open)}
            >
                <ChevronDown
                    className={cn(
                        'size-4 transition-transform',
                        open && 'rotate-180',
                    )}
                />
                {open ? 'Skrýt podrobnosti' : 'Zobrazit podrobnosti'}
            </Button>
            {open && <InstallLog lines={lines} className="max-h-40" />}
        </div>
    );
}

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
