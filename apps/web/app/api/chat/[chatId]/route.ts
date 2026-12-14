import { proxyChatApiRequest } from '@/lib/chat-api-proxy';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;

  return proxyChatApiRequest(
    request,
    `/api/chat/${encodeURIComponent(chatId)}`,
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;

  return proxyChatApiRequest(
    request,
    `/api/chat/${encodeURIComponent(chatId)}`,
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;

  return proxyChatApiRequest(
    request,
    `/api/chat/${encodeURIComponent(chatId)}`,
  );
}
