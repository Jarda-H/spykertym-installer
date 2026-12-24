import { WifiOff } from 'lucide-react';
import { useState } from 'react';
import { GameList } from '@/components/installer/game-list';
import { GameView } from '@/components/installer/game-view';
import { MessageProvider } from '@/components/installer/message-dialog';
import { MessageBar } from '@/components/installer/server-message';
import { Titlebar } from '@/components/installer/titlebar';
import { useOnline } from '@/hooks/use-online';
import { useServerMessages } from '@/hooks/use-server-messages';
import { STRINGS } from '@/lib/config';

const LAST_GAME_KEY = 'last';

export function App() {
    const online = useOnline();
    const { messages, dismiss } = useServerMessages();
    const general = messages.find((message) => message.gameId === null);
    const [gameId, setGameId] = useState(() =>
        localStorage.getItem(LAST_GAME_KEY),
    );

    const selectGame = (id: string) => {
        localStorage.setItem(LAST_GAME_KEY, id);
        setGameId(id);
    };

    return (
        <MessageProvider>
            <div className="flex h-full flex-col">
                <Titlebar onSelectGame={selectGame} />
                {!online && (
                    <div
                        role="status"
                        className="flex shrink-0 items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground"
                    >
                        <WifiOff className="size-4 shrink-0" />
                        {STRINGS.offline}
                    </div>
                )}
                {general && <MessageBar message={general} onDismiss={dismiss} />}
                <div className="flex min-h-0 flex-1">
                    <GameList selectedId={gameId} onSelect={selectGame} />
                    <GameView
                        gameId={gameId}
                        messages={messages.filter(
                            (message) => gameId !== null && message.gameId === gameId,
                        )}
                        onDismissMessage={dismiss}
                    />
                </div>
            </div>
        </MessageProvider>
    );
}
