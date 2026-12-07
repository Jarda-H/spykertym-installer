import { cn } from '@/lib/utils';

function renderShortcodes(html: string): string {
    return html.replace(
        /(?:<p>\s*)?\[(info|warning)\]([\s\S]*?)\[\/\1\](?:\s*<\/p>)?/g,
        (_match, type: string, text: string) =>
            `<div data-callout="${type}">${text}</div>`,
    );
}

export function RichText({
    html,
    className,
}: {
    html: string | null | undefined;
    className?: string;
}) {
    if (!html) {
        return null;
    }

    return (
        <div
            className={cn('rich-text', className)}
            dangerouslySetInnerHTML={{ __html: renderShortcodes(html) }}
        />
    );
}
