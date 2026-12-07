import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({
    title,
    description,
    children,
    className,
}: {
    title: ReactNode;
    description?: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'flex flex-wrap items-end justify-between gap-4',
                className,
            )}
        >
            <div className="space-y-2">
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                    {title}
                </h1>
                {description && (
                    <p className="max-w-2xl text-muted">{description}</p>
                )}
            </div>
            {children}
        </div>
    );
}

export function Container({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn('mx-auto w-full max-w-6xl px-4', className)}>
            {children}
        </div>
    );
}

export function SectionTitle({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <h2 className={cn('text-xl font-semibold tracking-tight', className)}>
            {children}
        </h2>
    );
}
