import { Alert, Button } from '@heroui/react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Gift, Info, Newspaper, TriangleAlert, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { MessageType, ServerMessage } from '@/lib/messages';
import { cn } from '@/lib/utils';

type Props = { message: ServerMessage; onDismiss: (id: string) => void };

const STYLES: Record<
    MessageType,
    { icon: LucideIcon; status: 'accent' | 'warning' | 'success'; bar: string }
> = {
    info: {
        icon: Info,
        status: 'accent',
        bar: 'bg-accent-soft text-accent-soft-foreground',
    },
    news: {
        icon: Newspaper,
        status: 'accent',
        bar: 'bg-accent-soft text-accent-soft-foreground',
    },
    warning: {
        icon: TriangleAlert,
        status: 'warning',
        bar: 'bg-warning-soft text-warning-soft-foreground',
    },
    contest: {
        icon: Gift,
        status: 'success',
        bar: 'bg-success-soft text-success-soft-foreground',
    },
};

function MessageActions({ message, onDismiss }: Props) {
    const { url } = message;

    return (
        <>
            {url && (
                <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0"
                    onPress={() => openUrl(url)}
                >
                    {message.button}
                </Button>
            )}
            {message.dismissible && (
                <button
                    type="button"
                    aria-label="Zavřít zprávu"
                    title="Zavřít"
                    onClick={() => onDismiss(message.id)}
                    className="shrink-0 rounded-lg p-1 opacity-70 transition-opacity hover:opacity-100"
                >
                    <X className="size-4" />
                </button>
            )}
        </>
    );
}

export function MessageBar({ message, onDismiss }: Props) {
    const { icon: Icon, bar } = STYLES[message.type];

    return (
        <div
            role="status"
            className={cn('flex shrink-0 items-center gap-3 px-4 py-2 text-sm', bar)}
        >
            <Icon className="size-4 shrink-0" />
            <p className="line-clamp-2 min-w-0 flex-1">
                {message.title && <b className="font-semibold">{message.title}</b>}
                {message.title && message.text && ' '}
                {message.text}
            </p>
            <MessageActions message={message} onDismiss={onDismiss} />
        </div>
    );
}

export function GameMessage({ message, onDismiss }: Props) {
    const { icon: Icon, status } = STYLES[message.type];

    return (
        <Alert status={status}>
            <Alert.Indicator>
                <Icon className="size-5" />
            </Alert.Indicator>
            <Alert.Content>
                <Alert.Title>{message.title || message.text}</Alert.Title>
                {message.title && message.text && (
                    <Alert.Description>{message.text}</Alert.Description>
                )}
            </Alert.Content>
            <MessageActions message={message} onDismiss={onDismiss} />
        </Alert>
    );
}
