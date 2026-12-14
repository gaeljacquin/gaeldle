'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useChat } from '@ai-sdk/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconLoader2,
  IconMessageCircle,
  IconHelpCircle,
  IconCheck,
  IconPlus,
  IconPencil,
  IconPlayerStop,
  IconSend,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { Button } from '@workspace/ui/button';
import { Card, CardContent } from '@workspace/ui/card';
import { Textarea } from '@workspace/ui/textarea';
import { cn } from '@workspace/ui/lib/utils';
import { Separator } from '@workspace/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@workspace/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@workspace/ui/alert-dialog';
import { Skeleton } from '@workspace/ui/skeleton';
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

const SUGGESTED_PROMPTS = [
  'Add Hades to Steam',
  'Add Hollow Knight to Steam and GOG',
  'Add Celeste to Steam and mark it as a demo',
  'Add Stardew Valley to Steam, GOG, and Xbox',
  'Add Portal 2 to Steam',
  'Add The Witcher 3 to GOG and Epic',
  'Add Slay the Spire to Steam and Nintendo',
  'Add Dead Cells to Steam and mark it as a demo',
];
const PROMPT_COLORS = [
  'bg-sky-100 text-sky-900',
  'bg-rose-100 text-rose-900',
  'bg-amber-100 text-amber-950',
  'bg-emerald-100 text-emerald-950',
  'bg-violet-100 text-violet-950',
  'bg-cyan-100 text-cyan-950',
];
const UNSUPPORTED_REPLY = 'That request isn’t supported yet.';

async function fetchData<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store' });
  const responseText = await response.text();
  let result: ApiResult<T> | null = null;

  if (responseText) {
    try {
      result = JSON.parse(responseText) as ApiResult<T>;
    } catch {
      throw new Error('The chat service returned an invalid response.');
    }
  }

  if (!response.ok || !result?.success) {
    throw new Error(
      result?.error ?? `Unable to complete chat request (${response.status}).`,
    );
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
  const [suggestions] = useState(() => {
    const prompts = [...SUGGESTED_PROMPTS];
    for (let index = prompts.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1));
      [prompts[index], prompts[target]] = [prompts[target], prompts[index]];
    }
    return prompts.slice(0, 3).map((text) => ({
      text,
      color: PROMPT_COLORS[Math.floor(Math.random() * PROMPT_COLORS.length)],
    }));
  });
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

  const usedMessageKeys = new Set<string>();
  const messageElements = messages.map((message, index) => {
    const messageId = message.id.trim() || `message-${index}`;
    let key = messageId;
    let duplicateIndex = 0;
    while (usedMessageKeys.has(key)) {
      duplicateIndex += 1;
      key = `${messageId}-${index}-${duplicateIndex}`;
    }
    usedMessageKeys.add(key);

    const text = message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .join('');

    if (!text) return null;

    return (
      <div key={key}>
        <div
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
        {message.role === 'assistant' && text.trim() === UNSUPPORTED_REPLY ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map(({ text: suggestion, color }) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setInput(suggestion)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80',
                  color,
                )}
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  });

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
            <h2 className="text-lg font-semibold">Manage your game library</h2>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {suggestions.map(({ text, color }) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => setInput(text)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80',
                    color,
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {messageElements}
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
            placeholder="Ask away..."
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
      </div>
    </div>
  );
}

export function ChatView() {
  const queryClient = useQueryClient();
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatSummary | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const renameContainerRef = useRef<HTMLDivElement>(null);
  const chatsQuery = useQuery({
    queryKey: ['chats'],
    queryFn: () => fetchData<ChatSummary[]>('/api/chat'),
    staleTime: 30_000,
  });
  const chats = chatsQuery.data ?? [];
  const activeChatId = selectedChatId ?? chats[0]?.id ?? null;
  const selectedChatQuery = useQuery({
    queryKey: ['chat', activeChatId],
    queryFn: () => fetchData<ChatRecord>(`/api/chat/${activeChatId}`),
    enabled: activeChatId !== null,
    staleTime: 2 * 60_000,
  });
  const selectedChat = selectedChatQuery.data ?? null;

  useEffect(() => {
    if (selectedChatId === null && chats.length > 0) {
      setSelectedChatId(chats[0].id);
    }
  }, [chats, selectedChatId]);

  useEffect(() => {
    if (!renamingId) return;

    const cancelOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !renameContainerRef.current?.contains(event.target)
      ) {
        setRenamingId(null);
      }
    };

    document.addEventListener('pointerdown', cancelOnOutsideClick);
    return () =>
      document.removeEventListener('pointerdown', cancelOnOutsideClick);
  }, [renamingId]);

  const openChat = useCallback((chatId: string) => {
    setSelectedChatId(chatId);
    setError(null);
  }, []);

  const prefetchChat = useCallback(
    (chatId: string) => {
      void queryClient.prefetchQuery({
        queryKey: ['chat', chatId],
        queryFn: () => fetchData<ChatRecord>(`/api/chat/${chatId}`),
        staleTime: 2 * 60_000,
      });
    },
    [queryClient],
  );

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

      setSelectedChatId(record.id);
      queryClient.setQueryData(['chat', record.id], record);
      queryClient.setQueryData<ChatSummary[]>(['chats'], (previous = []) => [
        record,
        ...previous.filter((chat) => chat.id !== record.id),
      ]);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to create chat.',
      );
    }
  }, [queryClient]);

  const renameChat = async (chat: ChatSummary) => {
    const title = renameTitle.trim();
    if (!title) return;
    try {
      const updated = await fetchData<Pick<ChatSummary, 'id' | 'title'>>(
        `/api/chat/${chat.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title }),
        },
      );
      queryClient.setQueryData<ChatSummary[]>(['chats'], (items = []) =>
        items.map((item) =>
          item.id === updated.id ? { ...item, title: updated.title } : item,
        ),
      );
      queryClient.setQueryData<ChatRecord>(['chat', updated.id], (record) =>
        record ? { ...record, title: updated.title } : record,
      );
      setRenamingId(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to rename chat.',
      );
    }
  };

  const deleteChat = async () => {
    if (!deleteTarget) return;
    try {
      await fetchData(`/api/chat/${deleteTarget.id}`, { method: 'DELETE' });
      const remaining = chats.filter((chat) => chat.id !== deleteTarget.id);
      queryClient.setQueryData(['chats'], remaining);
      queryClient.removeQueries({ queryKey: ['chat', deleteTarget.id] });
      if (selectedChatId === deleteTarget.id) {
        setSelectedChatId(remaining[0]?.id ?? null);
      }
      setDeleteTarget(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Unable to delete chat.',
      );
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DashboardHeader
        title="Chat"
        icon={IconMessageCircle}
        rightElement={
          <Button
            variant="ghost"
            size="icon"
            aria-label="Chat help"
            onClick={() => setHelpOpen(true)}
          >
            <IconHelpCircle size={20} aria-hidden="true" />
          </Button>
        }
      />

      <div className="container mx-auto flex min-h-0 flex-1 gap-4 p-4 md:p-6">
        <Card className="hidden w-64 shrink-0 md:flex md:flex-col">
          <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            <Button
              variant="outline"
              size="sm"
              className="justify-start"
              onClick={() => void createChat()}
            >
              <IconPlus size={16} aria-hidden="true" />
              New chat
            </Button>
            <Separator className="my-1" />
            <h2 className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              History
            </h2>
            {chatsQuery.isPending
              ? Array.from({ length: 5 }, (_, index) => (
                  <Skeleton
                    key={`chat-history-skeleton-${index}`}
                    className={cn(
                      'h-9 rounded-md',
                      index % 2 === 0 ? 'w-full' : 'w-4/5',
                    )}
                  />
                ))
              : chats.map((chat) => (
                  <div
                    key={chat.id}
                    ref={
                      renamingId === chat.id ? renameContainerRef : undefined
                    }
                    className={cn(
                      'group flex min-w-0 items-center gap-1 rounded-md px-2 py-1 hover:bg-muted',
                      activeChatId === chat.id ? 'bg-muted font-medium' : null,
                    )}
                  >
                    {renamingId === chat.id ? (
                      <input
                        autoFocus
                        value={renameTitle}
                        maxLength={80}
                        onChange={(event) => setRenameTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void renameChat(chat);
                          if (event.key === 'Escape') setRenamingId(null);
                        }}
                        className="min-w-0 flex-1 rounded bg-background px-1 py-1 text-sm"
                        aria-label="Rename chat"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openChat(chat.id)}
                        onMouseEnter={() => prefetchChat(chat.id)}
                        onFocus={() => prefetchChat(chat.id)}
                        className="min-w-0 flex-1 truncate py-1 text-left text-sm"
                      >
                        {chat.title}
                      </button>
                    )}
                    {renamingId === chat.id ? (
                      <>
                        <button
                          type="button"
                          aria-label="Cancel rename"
                          title="Cancel"
                          onClick={() => setRenamingId(null)}
                          className="rounded p-1 text-destructive hover:bg-destructive/10"
                        >
                          <IconX size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Save name for ${chat.title}`}
                          title="Save name"
                          onClick={() => void renameChat(chat)}
                          className="rounded p-1 text-green-600 hover:bg-green-600/10"
                        >
                          <IconCheck size={15} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Rename ${chat.title}`}
                        title="Rename chat"
                        onClick={() => {
                          setRenamingId(chat.id);
                          setRenameTitle(chat.title);
                        }}
                        className="rounded p-1 text-muted-foreground opacity-0 hover:text-foreground focus:opacity-100 group-hover:opacity-100"
                      >
                        <IconPencil size={14} />
                      </button>
                    )}
                    {renamingId !== chat.id ? (
                      <button
                        type="button"
                        aria-label={`Delete ${chat.title}`}
                        title="Delete chat"
                        onClick={() => setDeleteTarget(chat)}
                        className="rounded p-1 text-destructive opacity-0 hover:bg-destructive/10 focus:opacity-100 group-hover:opacity-100"
                      >
                        <IconTrash size={14} />
                      </button>
                    ) : null}
                  </div>
                ))}
          </CardContent>
        </Card>

        <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {error || chatsQuery.error ? (
            <p
              role="alert"
              className="border-b px-4 py-2 text-sm text-destructive"
            >
              {error ??
                (chatsQuery.error instanceof Error
                  ? chatsQuery.error.message
                  : 'Unable to load chats.')}
            </p>
          ) : null}
          {chatsQuery.isPending ||
          (activeChatId !== null && selectedChatQuery.isPending) ? (
            <div
              className="flex-1 space-y-5 p-4 md:p-6"
              aria-label="Loading chat thread"
            >
              <Skeleton className="h-16 w-3/5 rounded-md" />
              <Skeleton className="ml-auto h-12 w-2/5 rounded-md" />
              <Skeleton className="h-20 w-4/5 rounded-md" />
            </div>
          ) : selectedChat ? (
            <ChatThread
              key={selectedChat.id}
              chat={selectedChat}
              onUpdated={() => {
                void queryClient.invalidateQueries({
                  queryKey: ['chat', selectedChat.id],
                });
                void queryClient.invalidateQueries({ queryKey: ['chats'] });
              }}
            />
          ) : selectedChatQuery.error ? (
            <p role="alert" className="p-4 text-sm text-destructive">
              {selectedChatQuery.error instanceof Error
                ? selectedChatQuery.error.message
                : 'Unable to open chat.'}
            </p>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm text-muted-foreground">
                Create a chat to get started.
              </p>
            </div>
          )}
        </Card>
      </div>
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chat assistant help</DialogTitle>
            <DialogDescription>
              The assistant can find games in IGDB and add a selected game to
              one or more supported storefronts. It can mark demos for Steam,
              Epic, and Nintendo. Use the suggested prompts as examples.
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes “{deleteTarget?.title}” and its messages.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void deleteChat()}
            >
              Delete chat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
