import { proxyChatApiRequest } from '@/lib/chat-api-proxy';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return proxyChatApiRequest(request, '/api/chat');
}

export function POST(request: Request) {
  return proxyChatApiRequest(request, '/api/chat');
}
