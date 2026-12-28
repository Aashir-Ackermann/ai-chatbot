const rawApiUrl =
  process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:5001';
const API_URL = rawApiUrl.trim().replace(/\/+$/, '');

export async function apiRequest(endpoint, options = {}) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const normalizedEndpoint = endpoint.startsWith('/')
    ? endpoint
    : `/${endpoint}`;

  let res;
  try {
    res = await fetch(`${API_URL}${normalizedEndpoint}`, {
      ...options,
      headers,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'Unable to reach the server. Check your connection or wait a moment if the backend is starting up.'
    );
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}

async function streamSsePost(
  endpoint,
  body,
  { signal, onStart, onChunk, onDone, onError }
) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const normalizedEndpoint = endpoint.startsWith('/')
    ? endpoint
    : `/${endpoint}`;

  let res;
  try {
    res = await fetch(`${API_URL}${normalizedEndpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'Unable to reach the server. Check your connection or wait a moment if the backend is starting up.'
    );
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  if (!res.body) {
    throw new Error('Streaming is not supported in this browser.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let doneReceived = false;
  let errorReceived = false;

  const processBlock = (rawBlock) => {
    if (signal?.aborted) return;

    const lines = rawBlock.split(/\r?\n/);
    let eventName = 'message';
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;

    const dataStr = dataLines.join('\n').trim();
    if (!dataStr || dataStr === '[DONE]') return;

    let payload;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      return;
    }

    if (eventName === 'start') {
      onStart?.(payload);
    } else if (eventName === 'chunk') {
      onChunk?.(payload);
    } else if (eventName === 'done') {
      doneReceived = true;
      onDone?.(payload);
    } else if (eventName === 'error') {
      errorReceived = true;
      onError?.(payload);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        if (block.trim()) {
          processBlock(block);
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processBlock(buffer);
    }

    if (!doneReceived && !errorReceived && !signal?.aborted) {
      onError?.({
        error: 'Connection ended before the response finished.',
        rolledBack: false,
      });
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released after abort
    }
  }
}

export function streamChatRequest({
  sessionId,
  content,
  signal,
  onStart,
  onChunk,
  onDone,
  onError,
}) {
  return streamSsePost(
    '/api/chat/stream',
    { sessionId, content },
    { signal, onStart, onChunk, onDone, onError }
  );
}

export function streamRegenerateRequest({
  sessionId,
  messageId,
  signal,
  onStart,
  onChunk,
  onDone,
  onError,
}) {
  return streamSsePost(
    '/api/chat/regenerate',
    { sessionId, messageId },
    { signal, onStart, onChunk, onDone, onError }
  );
}

export function streamEditChatRequest({
  sessionId,
  messageId,
  content,
  signal,
  onStart,
  onChunk,
  onDone,
  onError,
}) {
  return streamSsePost(
    '/api/chat/edit',
    { sessionId, messageId, content },
    { signal, onStart, onChunk, onDone, onError }
  );
}