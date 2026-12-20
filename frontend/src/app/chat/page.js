'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api';

export default function ChatPage() {
  const router = useRouter();
  const messagesEndRef = useRef(null);

  const [user, setUser] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [category, setCategory] = useState('casual');
  const [input, setInput] = useState('');

  const [loadingAuth, setLoadingAuth] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // 1. Verify auth and load sessions on mount
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.replace('/login');
      return;
    }

    async function init() {
      try {
        const [userData, sessionList] = await Promise.all([
          apiRequest('/api/auth/me'),
          apiRequest('/api/sessions'),
        ]);
        setUser(userData);
        setSessions(sessionList);
        if (sessionList.length > 0) {
          setActiveSessionId(sessionList[0]._id);
        }
        setLoadingAuth(false);
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        router.replace('/login');
      }
    }

    init();
  }, [router]);

  // 2. Load messages whenever activeSessionId changes
  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    setError('');

    apiRequest(`/api/sessions/${activeSessionId}/messages`)
      .then((data) => {
        if (!cancelled) setMessages(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  // 3. Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function handleNewSession() {
    setError('');
    try {
      const newSession = await apiRequest('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Chat', category }),
      });
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSession._id);
      setMessages([]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteSession(e, id) {
    e.stopPropagation();
    setError('');
    try {
      await apiRequest(`/api/sessions/${id}`, { method: 'DELETE' });
      const remaining = sessions.filter((s) => s._id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        setActiveSessionId(remaining.length > 0 ? remaining[0]._id : null);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    setError('');
    setSending(true);
    setInput('');

    try {
      let currentSessionId = activeSessionId;

      // Auto-create a session if none is active
      if (!currentSessionId) {
        const title = trimmed.slice(0, 40);
        const created = await apiRequest('/api/sessions', {
          method: 'POST',
          body: JSON.stringify({ title, category }),
        });
        setSessions((prev) => [created, ...prev]);
        currentSessionId = created._id;
        setActiveSessionId(created._id);
      }

      // Optimistically show the user's message immediately
      const tempId = `temp-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        { _id: tempId, sender: 'user', content: trimmed },
      ]);
      const { userMessage, aiMessage } = await apiRequest('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ sessionId: currentSessionId, content: trimmed }),
      });

      // Replace temp message with saved userMessage + aiMessage
      setMessages((prev) => [
        ...prev.filter((m) => m._id !== tempId),
        userMessage,
        aiMessage,
      ]);

      // Move active session to the top of the sidebar
      setSessions((prev) => {
        const current = prev.find((s) => s._id === currentSessionId);
        if (!current) return prev;
        return [current, ...prev.filter((s) => s._id !== currentSessionId)];
      });
    } catch (err) {
      setError(err.message);
      setMessages((prev) => prev.filter((m) => !m._id.startsWith('temp-')));
      setInput(trimmed);
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend(e);
    }
  }

  function handleLogout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/login');
  }

  if (loadingAuth) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400">
        Verifying session...
      </main>
    );
  }

  return (
    <div className="h-screen flex bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 flex flex-col border-r border-zinc-800 bg-zinc-900">
        <div className="p-4 border-b border-zinc-800 space-y-2">
          <button
            onClick={handleNewSession}
            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium transition cursor-pointer"
          >
            + New Chat
          </button>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-300 focus:outline-none focus:border-blue-500"
          >
            <option value="casual">Category: Casual</option>
            <option value="professional">Category: Professional</option>
            <option value="creative">Category: Creative</option>
          </select>
        </div>

        {/* Session List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center mt-6 px-2">
              No chats yet. Click &quot;+ New Chat&quot; or send a message.
            </p>
          ) : (
            sessions.map((session) => (
              <div
                key={session._id}
                onClick={() => setActiveSessionId(session._id)}
                className={`group flex items-center justify-between px-3 py-2 rounded-lg text-sm cursor-pointer transition ${
                  session._id === activeSessionId
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                <div className="truncate pr-2">
                  <div className="truncate">{session.title}</div>
                  <div className="text-[11px] text-zinc-500 capitalize">
                    {session.category}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDeleteSession(e, session._id)}
                  title="Delete chat"
                  className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 text-xs px-1 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-zinc-800 flex items-center justify-between">
          <div className="truncate pr-2">
            <div className="text-sm font-medium truncate">{user.name}</div>
            <div className="text-xs text-zinc-500 truncate">{user.email}</div>
          </div>
          <button
            onClick={handleLogout}
            className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs transition cursor-pointer"
          >
            Log Out
          </button>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col">
        {/* Error Banner */}
        {error && (
          <div className="px-6 py-2.5 bg-red-950 border-b border-red-800 text-red-200 text-sm flex justify-between items-center">
            <span>{error}</span>
            <button
              onClick={() => setError('')}
              className="text-xs text-red-300 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {loadingMessages ? (
            <p className="text-sm text-zinc-500 text-center mt-10">
              Loading messages...
            </p>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500">
              <h2 className="text-lg font-medium text-zinc-300 mb-1">
                {user.preferences?.botName || 'AI Assistant'}
              </h2>
              <p className="text-sm">Send a message below to start the conversation.</p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg._id}
                className={`flex ${
                  msg.sender === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-2xl px-4 py-3 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-100'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="px-4 py-3 rounded-2xl text-sm bg-zinc-900 border border-zinc-800 text-zinc-400">
                Thinking...
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={handleSend}
          className="p-4 border-t border-zinc-800 bg-zinc-900/50"
        >
          <div className="max-w-3xl mx-auto flex gap-2">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type your message... (Enter to send, Shift+Enter for new line)"
              disabled={sending}
              className="flex-1 resize-none px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-zinc-100 focus:outline-none focus:border-blue-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium transition cursor-pointer"
            >
              Send
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}