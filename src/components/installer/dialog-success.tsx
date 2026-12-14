import { Modal } from '@heroui/react';
import { Check } from 'lucide-react';

export function DialogSuccess({ title }: { title: string }) {
    return (
        <div className="flex flex-col items-center gap-3 pt-6 pb-2 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-success text-success-foreground">
                <Check className="size-8" strokeWidth={3} />
            </span>
            <Modal.Heading className="text-xl font-semibold">
                {title}
            </Modal.Heading>
        </div>
    );
}
