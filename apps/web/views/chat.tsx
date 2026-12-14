'use client';

import { useCallback, useEffect, useState } from 'react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useChat } from '@ai-sdk/react';
import {
  IconLoader2,
  IconMessageCircle,
  IconPlus,
  IconPlayerStop,
  IconSend,
} from '@tabler/icons-react';
import { Button } from '@workspace/ui/button';
import { Card, CardContent } from '@workspace/ui/card';
import { Textarea } from '@workspace/ui/textarea';
import { cn } from '@workspace/ui/lib/utils';
import { DashboardHeader } from '@/components/dashboard-header';

interface ChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface ChatRecord extends ChatSummary {
  messages: UIMessage[];
}

interface ApiResult<T> {
  success: boolean;
  data: T;
  error?: string;
}

async function fetchData<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store' });
  const result = (await response.json()) as ApiResult<T>;

  if (!response.ok || !result.success) {
    throw new Error(result.error ?? 'Unable to load chat.');
  }

  return result.data;
}

function ChatThread({
  chat,
  onUpdated,
}: {
  chat: ChatRecord;
  onUpdated: () => void;
}) {
  const [input, setInput] = useState('');
  const { messages, sendMessage, status, stop, error } = useChat({
    id: chat.id,
    messages: chat.messages,
    transport: new DefaultChatTransport({
      api: '/api/chat/messages',
      body: { chatId: chat.id },
    }),
    onFinish: onUpdated,
  });

  const isBusy = status === 'submitted' || status === 'streaming';

  const submit = async () => {
    const text = input.trim();
    if (text.length === 0 || isBusy) {
      return;
    }

    setInput('');
    await sendMessage({ text });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4 md:p-6">
        {messages.length === 0 ? (
          <div className="mx-auto mt-12 max-w-lg text-center">
            <IconMessageCircle
              className="mx-auto mb-3 text-primary"
              size={34}
              aria-hidden="true"
            />
            <h2 className="text-lg font-semibold">Add a game by chatting</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Tell me the game and which storefronts it belongs to. I can mark
              demos for Steam, Epic, or Nintendo.
            </p>
          </div>
        ) : null}
        {messages.map((message) => {
          const text = message.parts
            .flatMap((part) => (part.type === 'text' ? [part.text] : []))
            .join('');

          return text ? (
            <div
              key={message.id}
              className={cn(
                'flex',
                message.role === 'user' ? 'justify-end' : 'justify-start',
              )}
            >
              <div
                className={cn(
                  'max-w-[85%] whitespace-pre-wrap rounded-md px-4 py-3 text-sm leading-6',
                  message.role === 'user'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-foreground',
                )}
              >
                {text}
              </div>
            </div>
          ) : null;
        })}
        {isBusy ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <IconLoader2
              className="animate-spin"
              size={16}
              aria-hidden="true"
            />
            <span>Thinking…</span>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        ) : null}
      </div>

      <div className="border-t p-3 md:p-4">
        <form
          className="mx-auto flex max-w-4xl items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            aria-label="Message the game library assistant"
            placeholder="Add a game to Steam…"
            className="max-h-36 min-h-12 flex-1 resize-y rounded-md bg-background px-3 py-3 text-sm md:text-sm"
            disabled={isBusy}
          />
          {isBusy ? (
            <Button type="button" variant="outline" size="icon" onClick={stop}>
              <IconPlayerStop size={18} aria-hidden="true" />
              <span className="sr-only">Stop response</span>
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              disabled={input.trim().length === 0}
            >
              <IconSend size={18} aria-hidden="true" />
              <span className="sr-only">Send message</span>
            </Button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-4xl text-center text-xs text-muted-foreground">
          The assistant can only add games to the catalogue and selected
          storefronts.
        </p>
      </div>
    </div>
  );
}

export function ChatView() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [selectedChat, setSelectedChat] = useState<ChatRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshChats = useCallback(async () => {
    try {
      const data = await fetchData<ChatSummary[]>('/api/chat');

      setChats(data);

      return data;
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to load chats.',
      );
      return [];
    }
  }, []);

  const openChat = useCallback(async (chatId: string) => {
    try {
      const data = await fetchData<ChatRecord>(`/api/chat/${chatId}`);

      setSelectedChat(data);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to open chat.',
      );
    }
  }, []);

  const createChat = useCallback(async () => {
    try {
      const data = await fetchData<Pick<ChatSummary, 'id' | 'title'>>(
        '/api/chat',
        { method: 'POST' },
      );
      const record: ChatRecord = {
        ...data,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [],
      };

      setSelectedChat(record);
      setChats((previous) => [record, ...previous]);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to create chat.',
      );
    }
  }, []);

  useEffect(() => {
    let active = true;

    void (async () => {
      const data = await refreshChats();

      if (active && data.length > 0) {
        await openChat(data[0].id);
      }

      if (active) {
        setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [openChat, refreshChats]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DashboardHeader
        title="Game assistant"
        icon={IconMessageCircle}
        rightElement={
          <Button variant="outline" size="sm" onClick={() => void createChat()}>
            <IconPlus size={16} aria-hidden="true" />
            New chat
          </Button>
        }
      />

      <div className="container mx-auto flex min-h-0 flex-1 gap-4 p-4 md:p-6">
        <Card className="hidden w-64 shrink-0 md:flex md:flex-col">
          <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            <h2 className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recent chats
            </h2>
            {chats.map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => void openChat(chat.id)}
                className={cn(
                  'truncate rounded-md px-3 py-2 text-left text-sm hover:bg-muted',
                  selectedChat?.id === chat.id ? 'bg-muted font-medium' : null,
                )}
              >
                {chat.title}
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              <IconLoader2
                className="mr-2 animate-spin"
                size={16}
                aria-hidden="true"
              />
              Loading chats…
            </div>
          ) : selectedChat ? (
            <ChatThread
              key={selectedChat.id}
              chat={selectedChat}
              onUpdated={() => void refreshChats()}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm text-muted-foreground">
                {error ?? 'Start a chat to add a game.'}
              </p>
              <Button onClick={() => void createChat()}>
                <IconPlus size={16} aria-hidden="true" />
                Start a chat
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
