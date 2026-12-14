import { NextResponse } from 'next/server';
import { hexclaveServerApp } from '@/hexclave/server';

export async function proxyChatApiRequest(
  request: Request,
  apiPath: string,
): Promise<Response> {
  if (request.method !== 'GET') {
    const origin = request.headers.get('origin');

    if (origin !== new URL(request.url).origin) {
      return NextResponse.json(
        { success: false, error: 'Invalid request origin' },
        { status: 403 },
      );
    }
  }

  const user = await hexclaveServerApp.getUser({ or: 'return-null' });

  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Authentication required' },
      { status: 401 },
    );
  }

  const authorization = await user.getAuthorizationHeader();

  if (!authorization) {
    return NextResponse.json(
      { success: false, error: 'Authentication required' },
      { status: 401 },
    );
  }

  const headers = new Headers({ Authorization: authorization });
  const contentType = request.headers.get('content-type');

  if (contentType) {
    headers.set('Content-Type', contentType);
  }

  const response = await fetch(`${process.env.apiUrl}${apiPath}`, {
    method: request.method,
    headers,
    body: request.method === 'GET' ? undefined : await request.arrayBuffer(),
    cache: 'no-store',
  });

  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete('content-length');
  responseHeaders.delete('connection');
  responseHeaders.delete('transfer-encoding');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
  });
}
