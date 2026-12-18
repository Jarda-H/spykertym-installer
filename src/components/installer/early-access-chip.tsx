import { Chip } from '@heroui/react';

export function EarlyAccessChip({ className }: { className?: string }) {
    return (
        <Chip size="sm" variant="soft" color="accent" className={className}>
            Předběžný přístup
        </Chip>
    );
}
