import { Button } from '@heroui/react';
import { ServerOff, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { GameList } from '@/components/installer/game-list';
import { GameView } from '@/components/installer/game-view';
import { HomeView } from '@/components/installer/home-view';
import { MessageProvider } from '@/components/installer/message-dialog';
import { MessageBar } from '@/components/installer/server-message';
import { Titlebar } from '@/components/installer/titlebar';
import { useGames } from '@/hooks/use-games';
import { useInstalledStatuses } from '@/hooks/use-installed-patches';
import { useOnline } from '@/hooks/use-online';
import { useServerRetry } from '@/hooks/use-server-down';
import { useServerMessages } from '@/hooks/use-server-messages';
import { STRINGS } from '@/lib/config';

export function App() {
    const online = useOnline();
    const { serverDown, checking, retry } = useServerRetry();
    const { messages, dismiss } = useServerMessages();
    const general = messages.find((message) => message.gameId === null);
    const [gameId, setGameId] = useState<string | null>(null);
    const games = useGames();
    const { statuses, latest } = useInstalledStatuses();

    return (
        <MessageProvider>
            <div className="flex h-full flex-col">
                <Titlebar onSelectGame={setGameId} />
                {!online && (
                    <div
                        role="status"
                        className="flex shrink-0 items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground"
                    >
                        <WifiOff className="size-4 shrink-0" />
                        {STRINGS.offline}
                    </div>
                )}
                {online && serverDown && (
                    <div
                        role="status"
                        className="flex shrink-0 items-center justify-center gap-3 bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground"
                    >
                        <ServerOff className="size-4 shrink-0" />
                        {STRINGS.server_down}
                        <Button
                            size="sm"
                            variant="secondary"
                            className="shrink-0"
                            isDisabled={checking}
                            onPress={retry}
                        >
                            Zkusit znovu
                        </Button>
                    </div>
                )}
                {general && <MessageBar message={general} onDismiss={dismiss} />}
                <div className="flex min-h-0 flex-1">
                    <GameList
                        games={games}
                        statuses={statuses}
                        selectedId={gameId}
                        onSelect={setGameId}
                        onHome={() => setGameId(null)}
                    />
                    {gameId === null ? (
                        <HomeView
                            games={games}
                            statuses={statuses}
                            latest={latest}
                            canLoad={online && !serverDown}
                            onSelect={setGameId}
                        />
                    ) : (
                        <GameView
                            gameId={gameId}
                            messages={messages.filter(
                                (message) => message.gameId === gameId,
                            )}
                            onDismissMessage={dismiss}
                        />
                    )}
                </div>
            </div>
        </MessageProvider>
    );
}
