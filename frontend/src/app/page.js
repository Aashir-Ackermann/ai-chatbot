'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  apiRequest,
  streamChatRequest,
  streamEditChatRequest,
  streamRegenerateRequest,
} from '@/lib/api';
import MessageBubble from '@/components/MessageBubble';
import SettingsModal from '@/components/SettingsModal';

const STARTER_PROMPTS = {
  casual: [
    'Explain how HTTPS encryption works in simple terms',
    'Give me a 15-minute weeknight dinner idea',
    'Quiz me with 3 tricky science trivia questions',
  ],
  professional: [
    'Draft a concise follow-up email after a technical interview',
    'Compare REST vs GraphQL in a decision table',
    'Create a 5-point code review checklist for Node.js APIs',
  ],
  creative: [
    'Write a 3-sentence mystery opening set on a night train',
    'Brainstorm 5 unique names for a minimalist coffee roaster',
    'Describe a rainy neon city from the perspective of a stray cat',
  ],
};

function sortSessions(list) {
  return [...list].sort((a, b) => {
    const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
    if (pinDiff !== 0) return pinDiff;
    const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    return timeB - timeA;
  });
}

export default function ChatPage() {
  const router = useRouter();
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const sessionsRef = useRef([]);
  const renamingRef = useRef(false);
  const pinningIdsRef = useRef(new Set());
  const deletingIdsRef = useRef(new Set());
  const creatingSessionRef = useRef(false);
  const updatingCategoryRef = useRef(false);
  const sendingRef = useRef(false);
  const sessionRequestRef = useRef(0);
  const abortControllerRef = useRef(null);
  const syncTimeoutRef = useRef(null);

  const [user, setUser] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [category, setCategory] = useState('casual');
  const [input, setInput] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [loadingAuth, setLoadingAuth] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingCategory, setUpdatingCategory] = useState(false);
  const [error, setError] = useState('');

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const clearPendingSync = useCallback(() => {
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
    }
  }, []);

  const abortActiveStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const invalidateAndAbortStream = useCallback(() => {
    sessionRequestRef.current += 1;
    sendingRef.current = false;
    clearPendingSync();
    abortActiveStream();
  }, [clearPendingSync, abortActiveStream]);

  const schedulePostStopSync = useCallback(
    (syncedSessionId, sendReqId, isCommitted) => {
      clearPendingSync();
      if (!syncedSessionId || typeof isCommitted !== 'function') return;

      const delays = [500, 1000, 1500, 2000];

      const attemptSync = (attemptIndex) => {
        syncTimeoutRef.current = setTimeout(() => {
          syncTimeoutRef.current = null;
          if (sendReqId !== sessionRequestRef.current) return;

          Promise.all([
            apiRequest(`/api/sessions/${syncedSessionId}/messages`),
            apiRequest('/api/sessions'),
          ])
            .then(([freshMessages, freshSessions]) => {
              if (sendReqId !== sessionRequestRef.current) return;

              if (isCommitted(freshMessages)) {
                setMessages(freshMessages);
                setSessions(sortSessions(freshSessions));
              } else if (attemptIndex + 1 < delays.length) {
                attemptSync(attemptIndex + 1);
              }
            })
            .catch(() => {
              if (
                sendReqId === sessionRequestRef.current &&
                attemptIndex + 1 < delays.length
              ) {
                attemptSync(attemptIndex + 1);
              }
            });
        }, delays[attemptIndex]);
      };

      attemptSync(0);
    },
    [clearPendingSync]
  );

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.replace('/login');
      return;
    }

    let cancelled = false;

    async function init() {
      try {
        const [userData, sessionList] = await Promise.all([
          apiRequest('/api/auth/me'),
          apiRequest('/api/sessions'),
        ]);
        if (cancelled) return;

        const sortedList = sortSessions(sessionList);
        setUser(userData);
        setSessions(sortedList);

        if (sortedList.length > 0) {
          const firstId = sortedList[0]._id;
          setActiveSessionId(firstId);
          try {
            const firstMessages = await apiRequest(
              `/api/sessions/${firstId}/messages`
            );
            if (!cancelled) {
              setMessages(firstMessages);
            }
          } catch (msgErr) {
            if (!cancelled) {
              setError(msgErr.message);
            }
          }
        }

        if (!cancelled) {
          setLoadingAuth(false);
        }
      } catch {
        if (cancelled) return;
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        router.replace('/login');
      }
    }

    init();
    return () => {
      cancelled = true;
      invalidateAndAbortStream();
    };
  }, [router, invalidateAndAbortStream]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: sending ? 'auto' : 'smooth',
    });
  }, [messages, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  }, [input]);

  async function handleSelectSession(id) {
    setSidebarOpen(false);
    if (id === activeSessionId) return;

    invalidateAndAbortStream();
    const reqId = sessionRequestRef.current;
    setSending(false);
    setActiveSessionId(id);
    setLoadingMessages(true);
    setError('');

    try {
      const data = await apiRequest(`/api/sessions/${id}/messages`);
      if (reqId === sessionRequestRef.current) {
        setMessages(data);
      }
    } catch (err) {
      if (reqId === sessionRequestRef.current && err?.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      if (reqId === sessionRequestRef.current) {
        setLoadingMessages(false);
      }
    }
  }

  async function handleNewSession() {
    if (creatingSessionRef.current) return;
    creatingSessionRef.current = true;

    invalidateAndAbortStream();
    const reqId = sessionRequestRef.current;
    setSending(false);
    setLoadingMessages(false);
    setError('');

    try {
      const newSession = await apiRequest('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Chat', category }),
      });
      setSessions((prev) => sortSessions([newSession, ...prev]));
      if (reqId !== sessionRequestRef.current) return;
      setActiveSessionId(newSession._id);
      setMessages([]);
      setSidebarOpen(false);
    } catch (err) {
      if (reqId === sessionRequestRef.current) {
        setError(err.message);
      }
    } finally {
      creatingSessionRef.current = false;
    }
  }

  async function handleDeleteSession(e, id) {
    e.stopPropagation();
    if (deletingIdsRef.current.has(id)) return;
    deletingIdsRef.current.add(id);

    setError('');
    const isDeletingActive = activeSessionId === id;
    let deleteReqId = null;

    if (isDeletingActive) {
      invalidateAndAbortStream();
      deleteReqId = sessionRequestRef.current;
      setSending(false);
      setLoadingMessages(false);
    }

    try {
      await apiRequest(`/api/sessions/${id}`, { method: 'DELETE' });
      const remaining = sessionsRef.current.filter((s) => s._id !== id);
      setSessions((prev) => prev.filter((s) => s._id !== id));

      if (isDeletingActive && deleteReqId === sessionRequestRef.current) {
        if (remaining.length > 0) {
          const nextId = remaining[0]._id;
          setActiveSessionId(nextId);
          setLoadingMessages(true);
          try {
            const data = await apiRequest(`/api/sessions/${nextId}/messages`);
            if (deleteReqId === sessionRequestRef.current) {
              setMessages(data);
            }
          } catch (msgErr) {
            if (
              deleteReqId === sessionRequestRef.current &&
              msgErr?.name !== 'AbortError'
            ) {
              setError(msgErr.message);
            }
          } finally {
            if (deleteReqId === sessionRequestRef.current) {
              setLoadingMessages(false);
            }
          }
        } else {
          setActiveSessionId(null);
          setMessages([]);
          setLoadingMessages(false);
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      deletingIdsRef.current.delete(id);
    }
  }

  async function handleTogglePin(e, session) {
    e.stopPropagation();
    if (pinningIdsRef.current.has(session._id)) return;
    pinningIdsRef.current.add(session._id);
    setError('');

    try {
      const updated = await apiRequest(`/api/sessions/${session._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned: !session.isPinned }),
      });
      setSessions((prev) =>
        sortSessions(
          prev.map((s) =>
            s._id === session._id
              ? { ...s, isPinned: Boolean(updated.isPinned) }
              : s
          )
        )
      );
    } catch (err) {
      setError(err.message);
    } finally {
      pinningIdsRef.current.delete(session._id);
    }
  }

  async function handleChangeSessionCategory(sessionId, nextCategory) {
    if (sendingRef.current || updatingCategoryRef.current || !sessionId) return;
    const current = sessionsRef.current.find((s) => s._id === sessionId);
    if (!current || current.category === nextCategory) return;

    updatingCategoryRef.current = true;
    setUpdatingCategory(true);
    setError('');
    try {
      const updated = await apiRequest(`/api/sessions/${sessionId}`, {
        method: 'PATCH',
        body: JSON.stringify({ category: nextCategory }),
      });
      setSessions((prev) =>
        prev.map((s) =>
          s._id === sessionId ? { ...s, category: updated.category } : s
        )
      );
    } catch (err) {
      setError(err.message);
    } finally {
      updatingCategoryRef.current = false;
      setUpdatingCategory(false);
    }
  }

  function startEditing(e, session) {
    e.stopPropagation();
    renamingRef.current = false;
    setEditingSessionId(session._id);
    setEditingTitle(session.title);
  }

  async function handleRenameSubmit(e, id) {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();
    if (renamingRef.current) return;

    renamingRef.current = true;
    const trimmed = editingTitle.trim();
    const existing = sessionsRef.current.find((s) => s._id === id);
    if (!trimmed || (existing && existing.title === trimmed)) {
      setEditingSessionId((curr) => (curr === id ? null : curr));
      return;
    }

    try {
      const updated = await apiRequest(`/api/sessions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      setSessions((prev) =>
        prev.map((s) => (s._id === id ? { ...s, title: updated.title } : s))
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setEditingSessionId((curr) => (curr === id ? null : curr));
    }
  }

  async function handleSavePreferences(prefs) {
    const updatedUser = await apiRequest('/api/users/preferences', {
      method: 'PATCH',
      body: JSON.stringify(prefs),
    });
    setUser(updatedUser);
    localStorage.setItem('user', JSON.stringify(updatedUser));
  }

  async function handleRateMessage(messageId, rating) {
    setError('');
    try {
      const updated = await apiRequest(`/api/messages/${messageId}/rating`, {
        method: 'PATCH',
        body: JSON.stringify({ rating }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m._id === messageId ? { ...m, rating: updated.rating } : m
        )
      );
    } catch (err) {
      setError(err.message);
    }
  }

  function bumpSessionToTop(sessionId, sessionTitle) {
    setSessions((prev) => {
      const exists = prev.some((s) => s._id === sessionId);
      if (!exists) return prev;
      const nowIso = new Date().toISOString();
      return sortSessions(
        prev.map((s) =>
          s._id === sessionId
            ? {
                ...s,
                title: sessionTitle || s.title,
                updatedAt: nowIso,
              }
            : s
        )
      );
    });
  }

  function handleStopGenerating() {
    abortActiveStream();
  }

  async function sendMessage(rawText) {
    const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
    if (!trimmed || sendingRef.current) return;

    sendingRef.current = true;
    clearPendingSync();
    const sendReqId = ++sessionRequestRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError('');
    setSending(true);
    setInput('');

    let currentSessionId = activeSessionId;
    const tempUserId = `temp-user-${sendReqId}`;
    const tempAiId = `temp-ai-${sendReqId}`;
    let savedUserId = null;
    let accumulatedText = '';

    const syncPartialSend = () => {
      const expectedPrefix = accumulatedText.trim();
      const expectedUserId = savedUserId;
      schedulePostStopSync(currentSessionId, sendReqId, (freshMessages) => {
        const lastMsg = freshMessages[freshMessages.length - 1];
        const prevMsg = freshMessages[freshMessages.length - 2];
        return Boolean(
          lastMsg &&
            lastMsg.sender === 'ai' &&
            (!expectedUserId || prevMsg?._id === expectedUserId) &&
            typeof lastMsg.content === 'string' &&
            lastMsg.content.trim().startsWith(expectedPrefix)
        );
      });
    };

    try {
      if (!currentSessionId) {
        const title = trimmed.slice(0, 40);
        const created = await apiRequest('/api/sessions', {
          method: 'POST',
          body: JSON.stringify({ title, category }),
          signal: controller.signal,
        });
        if (sendReqId !== sessionRequestRef.current) return;
        setSessions((prev) => sortSessions([created, ...prev]));
        currentSessionId = created._id;
        setActiveSessionId(created._id);
      }

      if (sendReqId !== sessionRequestRef.current) return;

      setMessages((prev) => [
        ...prev,
        { _id: tempUserId, sender: 'user', content: trimmed },
        { _id: tempAiId, sender: 'ai', content: '', isStreaming: true },
      ]);

      await streamChatRequest({
        sessionId: currentSessionId,
        content: trimmed,
        signal: controller.signal,
        onStart: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          if (data.userMessage) {
            savedUserId = data.userMessage._id;
            setMessages((prev) =>
              prev.map((m) => (m._id === tempUserId ? data.userMessage : m))
            );
          }
        },
        onChunk: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          const delta = typeof data.text === 'string' ? data.text : '';
          if (!delta) return;
          accumulatedText += delta;
          const nextText = accumulatedText;
          setMessages((prev) =>
            prev.map((m) =>
              m._id === tempAiId ? { ...m, content: nextText } : m
            )
          );
        },
        onDone: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setMessages((prev) =>
            prev.map((m) => {
              if (
                m._id === tempUserId ||
                (savedUserId && m._id === savedUserId)
              ) {
                return data.userMessage || m;
              }
              if (m._id === tempAiId) {
                return data.aiMessage || { ...m, isStreaming: false };
              }
              return m;
            })
          );
          bumpSessionToTop(currentSessionId, data.sessionTitle);
        },
        onError: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setError(data.error || 'Failed to stream AI response.');

          if (data.rolledBack || !accumulatedText.trim()) {
            setMessages((prev) =>
              prev.filter(
                (m) =>
                  m._id !== tempUserId &&
                  m._id !== tempAiId &&
                  (!savedUserId || m._id !== savedUserId)
              )
            );
            setInput(trimmed);
          } else if (data.userMessage || data.aiMessage) {
            setMessages((prev) =>
              prev.map((m) => {
                if (
                  m._id === tempUserId ||
                  (savedUserId && m._id === savedUserId)
                ) {
                  return data.userMessage || m;
                }
                if (m._id === tempAiId) {
                  return data.aiMessage || { ...m, isStreaming: false };
                }
                return m;
              })
            );
            if (data.sessionTitle) {
              bumpSessionToTop(currentSessionId, data.sessionTitle);
            }
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialSend();
          }
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (sendReqId === sessionRequestRef.current) {
          if (!accumulatedText.trim()) {
            setMessages((prev) =>
              prev.filter(
                (m) =>
                  m._id !== tempUserId &&
                  m._id !== tempAiId &&
                  (!savedUserId || m._id !== savedUserId)
              )
            );
            setInput(trimmed);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialSend();
          }
        }
        return;
      }

      if (sendReqId === sessionRequestRef.current) {
        setError(err.message);
        setMessages((prev) =>
          prev.filter(
            (m) =>
              m._id !== tempUserId &&
              m._id !== tempAiId &&
              (!savedUserId || m._id !== savedUserId)
          )
        );
        setInput(trimmed);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (sendReqId === sessionRequestRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }

  function handleSend(e) {
    e.preventDefault();
    sendMessage(input);
  }

  async function handleRegenerate(messageId) {
    if (sendingRef.current || !activeSessionId) return;
    const targetIndex = messages.findIndex((m) => m._id === messageId);
    if (targetIndex === -1) return;

    const previousMessages = messages;
    const currentSessionId = activeSessionId;

    sendingRef.current = true;
    clearPendingSync();
    const sendReqId = ++sessionRequestRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const tempAiId = `temp-ai-${sendReqId}`;
    let accumulatedText = '';

    const syncPartialRegenerate = () => {
      const expectedPrefix = accumulatedText.trim();
      schedulePostStopSync(currentSessionId, sendReqId, (freshMessages) => {
        const stillHasOld = freshMessages.some((m) => m._id === messageId);
        const lastMsg = freshMessages[freshMessages.length - 1];
        return Boolean(
          !stillHasOld &&
            lastMsg &&
            lastMsg.sender === 'ai' &&
            typeof lastMsg.content === 'string' &&
            lastMsg.content.trim().startsWith(expectedPrefix)
        );
      });
    };

    setError('');
    setSending(true);
    setMessages([
      ...previousMessages.slice(0, targetIndex),
      { _id: tempAiId, sender: 'ai', content: '', isStreaming: true },
    ]);

    try {
      await streamRegenerateRequest({
        sessionId: currentSessionId,
        messageId,
        signal: controller.signal,
        onChunk: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          const delta = typeof data.text === 'string' ? data.text : '';
          if (!delta) return;
          accumulatedText += delta;
          const nextText = accumulatedText;
          setMessages((prev) =>
            prev.map((m) =>
              m._id === tempAiId ? { ...m, content: nextText } : m
            )
          );
        },
        onDone: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setMessages((prev) =>
            prev.map((m) =>
              m._id === tempAiId
                ? data.aiMessage || { ...m, isStreaming: false }
                : m
            )
          );
          bumpSessionToTop(currentSessionId, data.sessionTitle);
        },
        onError: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setError(data.error || 'Failed to regenerate AI response.');
          if (data.rolledBack || !accumulatedText.trim()) {
            setMessages(previousMessages);
          } else if (data.aiMessage) {
            setMessages((prev) =>
              prev.map((m) => (m._id === tempAiId ? data.aiMessage : m))
            );
            bumpSessionToTop(currentSessionId, data.sessionTitle);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialRegenerate();
          }
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (sendReqId === sessionRequestRef.current) {
          if (!accumulatedText.trim()) {
            setMessages(previousMessages);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialRegenerate();
          }
        }
        return;
      }

      if (sendReqId === sessionRequestRef.current) {
        setError(err.message);
        setMessages(previousMessages);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (sendReqId === sessionRequestRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }

  async function handleEditMessage(messageId, newContent) {
    const trimmed = newContent.trim();
    if (!trimmed || sendingRef.current || !activeSessionId) return;

    const targetIndex = messages.findIndex((m) => m._id === messageId);
    if (targetIndex === -1) return;

    const previousMessages = messages;
    const currentSessionId = activeSessionId;

    sendingRef.current = true;
    clearPendingSync();
    const sendReqId = ++sessionRequestRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const tempAiId = `temp-ai-${sendReqId}`;
    let accumulatedText = '';

    const syncPartialEdit = () => {
      const expectedPrefix = accumulatedText.trim();
      schedulePostStopSync(currentSessionId, sendReqId, (freshMessages) => {
        const lastMsg = freshMessages[freshMessages.length - 1];
        const prevMsg = freshMessages[freshMessages.length - 2];
        return Boolean(
          prevMsg &&
            prevMsg._id === messageId &&
            prevMsg.content === trimmed &&
            lastMsg &&
            lastMsg.sender === 'ai' &&
            typeof lastMsg.content === 'string' &&
            lastMsg.content.trim().startsWith(expectedPrefix)
        );
      });
    };

    setError('');
    setSending(true);
    setMessages([
      ...previousMessages.slice(0, targetIndex),
      { ...previousMessages[targetIndex], content: trimmed },
      { _id: tempAiId, sender: 'ai', content: '', isStreaming: true },
    ]);

    try {
      await streamEditChatRequest({
        sessionId: currentSessionId,
        messageId,
        content: trimmed,
        signal: controller.signal,
        onChunk: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          const delta = typeof data.text === 'string' ? data.text : '';
          if (!delta) return;
          accumulatedText += delta;
          const nextText = accumulatedText;
          setMessages((prev) =>
            prev.map((m) =>
              m._id === tempAiId ? { ...m, content: nextText } : m
            )
          );
        },
        onDone: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setMessages((prev) =>
            prev.map((m) => {
              if (m._id === messageId && data.userMessage) {
                return data.userMessage;
              }
              if (m._id === tempAiId) {
                return data.aiMessage || { ...m, isStreaming: false };
              }
              return m;
            })
          );
          bumpSessionToTop(currentSessionId, data.sessionTitle);
        },
        onError: (data) => {
          if (sendReqId !== sessionRequestRef.current) return;
          setError(data.error || 'Failed to edit and resend message.');
          if (data.rolledBack || !accumulatedText.trim()) {
            setMessages(previousMessages);
          } else if (data.userMessage || data.aiMessage) {
            setMessages((prev) =>
              prev.map((m) => {
                if (m._id === messageId && data.userMessage) {
                  return data.userMessage;
                }
                if (m._id === tempAiId) {
                  return data.aiMessage || { ...m, isStreaming: false };
                }
                return m;
              })
            );
            bumpSessionToTop(currentSessionId, data.sessionTitle);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialEdit();
          }
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (sendReqId === sessionRequestRef.current) {
          if (!accumulatedText.trim()) {
            setMessages(previousMessages);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempAiId ? { ...m, isStreaming: false } : m
              )
            );
            syncPartialEdit();
          }
        }
        return;
      }

      if (sendReqId === sessionRequestRef.current) {
        setError(err.message);
        setMessages(previousMessages);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (sendReqId === sessionRequestRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }

  function handleExportChat() {
    if (!activeSession || messages.length === 0 || sending) return;

    const safeTitle =
      activeSession.title
        .replace(/[\\/:*?"<>|]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 50) || 'chat-export';

    const lines = [
      `# ${activeSession.title}`,
      '',
      `- **Category:** ${activeSession.category}`,
      `- **Assistant:** ${botName}`,
      `- **Exported:** ${new Date().toLocaleString()}`,
      '',
      '---',
      '',
    ];

    for (const msg of messages) {
      const roleLabel = msg.sender === 'user' ? user?.name || 'User' : botName;
      const ratingText =
        msg.sender === 'ai' && msg.rating ? ` *(Rated ${msg.rating}/5)*` : '';
      lines.push(`### ${roleLabel}${ratingText}`);
      lines.push('');
      lines.push(msg.content);
      lines.push('');
    }

    const blob = new Blob([lines.join('\n')], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeTitle}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  }

  function handleLogout() {
    invalidateAndAbortStream();
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/login');
  }

  const filteredSessions = sessions.filter((s) => {
    const matchesSearch = s.title
      .toLowerCase()
      .includes(searchQuery.trim().toLowerCase());
    const matchesCategory =
      filterCategory === 'all' || s.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const activeSession = sessions.find((s) => s._id === activeSessionId);
  const activeCategory = activeSession ? activeSession.category : category;
  const starterPrompts =
    STARTER_PROMPTS[activeCategory] || STARTER_PROMPTS.casual;
  const theme = user?.preferences?.theme || 'dark';
  const isLight = theme === 'light';
  const botName = user?.preferences?.botName || 'AI Assistant';
  const hasCustomInstructions = Boolean(
    user?.preferences?.customInstructions?.trim()
  );
  const hasStreamingMessage = messages.some((m) => m.isStreaming);

  if (loadingAuth || !user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400">
        Verifying session...
      </main>
    );
  }

  return (
    <div
      className={`h-screen flex overflow-hidden relative ${
        isLight ? 'bg-zinc-50 text-zinc-900' : 'bg-zinc-950 text-zinc-100'
      }`}
    >
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/60 z-20 md:hidden"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-64 flex flex-col border-r transform transition-transform duration-200 ${
          isLight
            ? 'border-zinc-200 bg-white'
            : 'border-zinc-800 bg-zinc-900'
        } ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div
          className={`p-4 border-b space-y-2 ${
            isLight ? 'border-zinc-200' : 'border-zinc-800'
          }`}
        >
          <button
            onClick={handleNewSession}
            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition cursor-pointer"
          >
            + New Chat
          </button>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={`w-full px-2.5 py-1.5 rounded-lg border text-xs focus:outline-none focus:border-blue-500 ${
              isLight
                ? 'bg-zinc-50 border-zinc-300 text-zinc-700'
                : 'bg-zinc-950 border-zinc-700 text-zinc-300'
            }`}
          >
            <option value="casual">New Chat Mode: Casual</option>
            <option value="professional">New Chat Mode: Professional</option>
            <option value="creative">New Chat Mode: Creative</option>
          </select>
        </div>

        <div
          className={`p-3 border-b space-y-2 ${
            isLight ? 'border-zinc-200' : 'border-zinc-800'
          }`}
        >
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats..."
            className={`w-full px-2.5 py-1.5 rounded-lg border text-xs placeholder-zinc-500 focus:outline-none focus:border-blue-500 ${
              isLight
                ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                : 'bg-zinc-950 border-zinc-700 text-zinc-200'
            }`}
          />
          <div className="flex gap-1">
            {['all', 'casual', 'professional', 'creative'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`flex-1 py-1 rounded text-[11px] capitalize transition cursor-pointer ${
                  filterCategory === cat
                    ? isLight
                      ? 'bg-zinc-900 text-white font-medium'
                      : 'bg-zinc-700 text-white font-medium'
                    : isLight
                    ? 'bg-zinc-100 text-zinc-600 hover:text-zinc-900'
                    : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {cat === 'professional' ? 'Pro' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredSessions.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center mt-6 px-2">
              {sessions.length === 0
                ? 'No chats yet. Click "+ New Chat" or send a message.'
                : 'No chats match your search.'}
            </p>
          ) : (
            filteredSessions.map((session) => (
              <div
                key={session._id}
                onClick={() => handleSelectSession(session._id)}
                className={`group flex items-center justify-between px-3 py-2 rounded-lg text-sm cursor-pointer transition ${
                  session._id === activeSessionId
                    ? isLight
                      ? 'bg-zinc-200 text-zinc-900 font-medium'
                      : 'bg-zinc-800 text-white'
                    : isLight
                    ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                    : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                {editingSessionId === session._id ? (
                  <form
                    onSubmit={(e) => handleRenameSubmit(e, session._id)}
                    onClick={(e) => e.stopPropagation()}
                    className="flex-1 flex items-center gap-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={(e) => handleRenameSubmit(e, session._id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          renamingRef.current = true;
                          setEditingSessionId((curr) =>
                            curr === session._id ? null : curr
                          );
                        }
                      }}
                      className={`w-full px-1.5 py-0.5 rounded border border-blue-500 text-xs focus:outline-none ${
                        isLight
                          ? 'bg-white text-zinc-900'
                          : 'bg-zinc-950 text-white'
                      }`}
                    />
                  </form>
                ) : (
                  <>
                    <div className="truncate pr-2">
                      <div className="truncate">{session.title}</div>
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 capitalize">
                        <span>{session.category}</span>
                        {session.isPinned && (
                          <span className="text-amber-500 font-medium">
                            ★ Pinned
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleTogglePin(e, session)}
                        title={session.isPinned ? 'Unpin chat' : 'Pin chat'}
                        className={`text-xs px-1 cursor-pointer ${
                          session.isPinned
                            ? 'text-amber-400 hover:text-amber-300'
                            : 'text-zinc-500 hover:text-amber-400'
                        }`}
                      >
                        {session.isPinned ? '★' : '☆'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => startEditing(e, session)}
                        title="Rename chat"
                        className="text-zinc-500 hover:text-blue-500 text-xs px-1 cursor-pointer"
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteSession(e, session._id)}
                        title="Delete chat"
                        className="text-zinc-500 hover:text-red-500 text-xs px-1 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        <div
          className={`p-4 border-t flex items-center justify-between gap-2 ${
            isLight ? 'border-zinc-200' : 'border-zinc-800'
          }`}
        >
          <div className="truncate">
            <div className="text-sm font-medium truncate">{user.name}</div>
            <div className="text-xs text-zinc-500 truncate">{user.email}</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {user.role === 'admin' && (
              <Link
                href="/admin"
                title="Admin Dashboard"
                className="px-2 py-1.5 rounded-md text-xs bg-blue-600 hover:bg-blue-500 text-white transition"
              >
                Admin
              </Link>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Preferences"
              className={`px-2 py-1.5 rounded-md text-xs transition cursor-pointer ${
                isLight
                  ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              ⚙
            </button>
            <button
              onClick={handleLogout}
              className={`px-2.5 py-1.5 rounded-md text-xs transition cursor-pointer ${
                isLight
                  ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              Log Out
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <header
          className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${
            isLight
              ? 'border-zinc-200 bg-white/80'
              : 'border-zinc-800 bg-zinc-900/50'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`md:hidden px-2.5 py-1.5 rounded-lg text-sm cursor-pointer ${
                isLight
                  ? 'bg-zinc-200 hover:bg-zinc-300'
                  : 'bg-zinc-800 hover:bg-zinc-700'
              }`}
              aria-label="Open sidebar"
            >
              ☰
            </button>
            <h1 className="text-sm font-medium truncate">
              {activeSession ? activeSession.title : botName}
            </h1>
          </div>

          {activeSession && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportChat}
                disabled={messages.length === 0 || sending || hasStreamingMessage}
                title="Download chat as Markdown"
                className={`text-xs px-2.5 py-1 rounded-lg border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isLight
                    ? 'bg-zinc-100 border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Export .md
              </button>
              <select
                value={activeSession.category}
                onChange={(e) =>
                  handleChangeSessionCategory(activeSession._id, e.target.value)
                }
                disabled={sending || hasStreamingMessage || updatingCategory}
                aria-label="Active chat mode"
                className={`text-xs px-2.5 py-1 rounded-lg border capitalize focus:outline-none focus:border-blue-500 disabled:opacity-50 cursor-pointer ${
                  isLight
                    ? 'bg-zinc-100 border-zinc-300 text-zinc-700'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                }`}
              >
                <option value="casual">Casual</option>
                <option value="professional">Professional</option>
                <option value="creative">Creative</option>
              </select>
            </div>
          )}
        </header>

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

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {loadingMessages ? (
            <p className="text-sm text-zinc-500 text-center mt-10">
              Loading messages...
            </p>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 max-w-xl mx-auto">
              <h2
                className={`text-lg font-medium mb-1 ${
                  isLight ? 'text-zinc-800' : 'text-zinc-300'
                }`}
              >
                {botName}
              </h2>
              <p className="text-sm mb-3">
                Send a message below or pick a starter prompt ({activeCategory}{' '}
                mode).
              </p>

              {hasCustomInstructions && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className={`mb-5 text-xs px-3 py-1 rounded-full border transition cursor-pointer ${
                    isLight
                      ? 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                      : 'bg-blue-950/60 border-blue-800 text-blue-300 hover:bg-blue-950'
                  }`}
                >
                  Custom instructions active · Edit
                </button>
              )}

              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage(prompt)}
                    className={`p-3 rounded-xl border text-left text-xs leading-relaxed transition cursor-pointer disabled:opacity-50 ${
                      isLight
                        ? 'bg-white border-zinc-200 text-zinc-700 hover:border-blue-400 hover:bg-zinc-50'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-blue-500 hover:bg-zinc-800/80'
                    }`}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <MessageBubble
                key={msg._id}
                message={msg}
                theme={theme}
                onRate={handleRateMessage}
                onRegenerate={handleRegenerate}
                onEdit={handleEditMessage}
                disabled={sending}
              />
            ))
          )}

          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={handleSend}
          className={`p-4 border-t ${
            isLight
              ? 'border-zinc-200 bg-white/80'
              : 'border-zinc-800 bg-zinc-900/50'
          }`}
        >
          <div className="max-w-3xl mx-auto flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Message ${botName}... (Enter to send, Shift+Enter for new line)`}
              disabled={sending}
              className={`flex-1 resize-none overflow-y-auto px-4 py-3 rounded-xl border text-sm leading-relaxed focus:outline-none focus:border-blue-500 disabled:opacity-50 ${
                isLight
                  ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-100'
              }`}
            />
            {sending ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                className="px-5 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition cursor-pointer shrink-0"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition cursor-pointer shrink-0"
              >
                Send
              </button>
            )}
          </div>
        </form>
      </main>

      {settingsOpen && (
        <SettingsModal
          user={user}
          onClose={handleCloseSettings}
          onSave={handleSavePreferences}
        />
      )}
    </div>
  );
}