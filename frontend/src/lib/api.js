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
  } catch {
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