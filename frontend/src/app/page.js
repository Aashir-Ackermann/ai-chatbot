'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api';

export default function ChatPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    console.log('Token in localStorage:', token);
    if (!token) {
      router.replace('/login');
      return;
    }

    apiRequest('/api/auth/me')
      .then((userData) => {
        console.log('User loaded:', userData);
        setUser(userData);
        setLoading(false);
      })
      .catch((err) => {
        console.error('/api/auth/me failed:', err.message);
        alert('Auth error: ' + err.message);
      });
  }, [router]);

  function handleLogout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/login');
  }

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400">
        Verifying session...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
      <div className="max-w-2xl mx-auto flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold">AI Chatbot</h1>
          <p className="text-sm text-zinc-400">
            Signed in as {user.name} ({user.email})
          </p>
        </div>
        <button
          onClick={handleLogout}
          className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm font-medium transition cursor-pointer"
        >
          Log Out
        </button>
      </div>
    </main>
  );
}