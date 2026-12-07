import { EmptyState } from '@heroui/react';
import { WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GameList } from '@/components/installer/game-list';
import { GameView } from '@/components/installer/game-view';
import { MessageProvider } from '@/components/installer/message-dialog';
import { Titlebar } from '@/components/installer/titlebar';
import { STRINGS } from '@/lib/config';

const LAST_GAME_KEY = 'last';

function useOnline() {
    const [online, setOnline] = useState(navigator.onLine);

    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);

        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);

    return online;
}

export function App() {
    const online = useOnline();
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
                {online ? (
                    <div className="flex min-h-0 flex-1">
                        <GameList selectedId={gameId} onSelect={selectGame} />
                        <GameView gameId={gameId} />
                    </div>
                ) : (
                    <EmptyState className="flex flex-1 flex-col items-center justify-center gap-3 text-lg">
                        <WifiOff className="size-10 text-muted" />
                        {STRINGS.no_internet}
                    </EmptyState>
                )}
            </div>
        </MessageProvider>
    );
}
