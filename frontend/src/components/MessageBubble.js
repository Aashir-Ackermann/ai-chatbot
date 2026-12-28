'use client';

import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function CodeBlock({ className, children }) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);
  const codeText = String(children).replace(/\n$/, '');
  const language = className ? className.replace('language-', '') : 'code';

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function handleCopy() {
    navigator.clipboard.writeText(codeText).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="my-3 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950">
      <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-800/80 text-xs text-zinc-400">
        <span>{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="hover:text-white transition cursor-pointer"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs leading-relaxed text-zinc-100">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

export default function MessageBubble({
  message,
  theme = 'dark',
  onRate,
  onRegenerate,
  onEdit,
  disabled = false,
}) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content || '');
  const copyTimerRef = useRef(null);

  const isUser = message.sender === 'user';
  const isLight = theme === 'light';
  const isStreaming = Boolean(message.isStreaming);
  const isTemp = String(message._id).startsWith('temp-');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function handleCopyMessage() {
    navigator.clipboard.writeText(message.content || '').catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
  }

  function handleStartEdit() {
    if (disabled || isTemp) return;
    setDraft(message.content || '');
    setEditing(true);
  }

  function handleCancelEdit() {
    setEditing(false);
    setDraft(message.content || '');
  }

  function handleSubmitEdit(e) {
    if (e && e.preventDefault) e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || disabled || !onEdit) return;
    setEditing(false);
    onEdit(message._id, trimmed);
  }

  function handleEditKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelEdit();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmitEdit(e);
    }
  }

  if (isUser) {
    const canEdit = Boolean(onEdit) && !isTemp && !disabled;

    return (
      <div className="flex justify-end">
        <div className="max-w-2xl w-full flex flex-col items-end">
          {editing ? (
            <form
              onSubmit={handleSubmitEdit}
              className={`w-full rounded-2xl border p-3 space-y-2 ${
                isLight
                  ? 'bg-white border-zinc-300 text-zinc-900'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-100'
              }`}
            >
              <textarea
                rows={3}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleEditKeyDown}
                className={`w-full resize-y px-3 py-2 rounded-lg border text-sm focus:outline-none focus:border-blue-500 ${
                  isLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-zinc-950 border-zinc-700 text-zinc-100'
                }`}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className={`px-3 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                    isLight
                      ? 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={disabled || !draft.trim()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer"
                >
                  Save &amp; Resend
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="px-4 py-3 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed bg-blue-600 text-white">
                {message.content}
              </div>
              <div className="flex items-center gap-2 mt-1 pr-1 text-[11px]">
                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className={`transition cursor-pointer ${
                    isLight
                      ? 'text-zinc-500 hover:text-zinc-800'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className={`transition cursor-pointer ${
                      isLight
                        ? 'text-zinc-500 hover:text-blue-600'
                        : 'text-zinc-500 hover:text-blue-400'
                    }`}
                  >
                    Edit
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const showRatingBar = Boolean(onRate) && !isStreaming && !isTemp;
  const showCopyButton = !isStreaming && Boolean(message.content);
  const showRegenerateButton =
    Boolean(onRegenerate) && !isStreaming && !isTemp && !disabled;
  const showActionRow = showRatingBar || showCopyButton || showRegenerateButton;

  return (
    <div className="flex justify-start">
      <div className="max-w-2xl">
        <div
          className={`px-4 py-3 rounded-2xl text-sm leading-relaxed border overflow-hidden ${
            isLight
              ? 'bg-white border-zinc-200 text-zinc-900 shadow-sm'
              : 'bg-zinc-900 border-zinc-800 text-zinc-100'
          }`}
        >
          {isStreaming && !message.content ? (
            <span className={isLight ? 'text-zinc-500' : 'text-zinc-400'}>
              Thinking...
            </span>
          ) : (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                pre: ({ children }) => <>{children}</>,
                p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                h1: ({ children }) => (
                  <h1 className="text-lg font-semibold mt-3 mb-1.5">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="text-base font-semibold mt-3 mb-1.5">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="text-sm font-semibold mt-2 mb-1">
                    {children}
                  </h3>
                ),
                ul: ({ children }) => (
                  <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal pl-5 mb-2 space-y-1">
                    {children}
                  </ol>
                ),
                a: ({ href, children }) => (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-500 underline hover:text-blue-400"
                  >
                    {children}
                  </a>
                ),
                table: ({ children }) => (
                  <div className="my-2 overflow-x-auto">
                    <table
                      className={`w-full text-xs border-collapse border ${
                        isLight ? 'border-zinc-300' : 'border-zinc-700'
                      }`}
                    >
                      {children}
                    </table>
                  </div>
                ),
                th: ({ children }) => (
                  <th
                    className={`border px-2 py-1 text-left font-semibold ${
                      isLight
                        ? 'border-zinc-300 bg-zinc-100'
                        : 'border-zinc-700 bg-zinc-800/40'
                    }`}
                  >
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td
                    className={`border px-2 py-1 ${
                      isLight ? 'border-zinc-300' : 'border-zinc-700'
                    }`}
                  >
                    {children}
                  </td>
                ),
                code: ({ className, children, node, ...rest }) => {
                  void node;
                  const isBlock =
                    Boolean(className) || String(children).includes('\n');
                  if (isBlock) {
                    return <CodeBlock className={className}>{children}</CodeBlock>;
                  }
                  return (
                    <code
                      className={`px-1.5 py-0.5 rounded text-xs font-mono ${
                        isLight
                          ? 'bg-zinc-100 text-blue-700'
                          : 'bg-zinc-800 text-blue-300'
                      }`}
                      {...rest}
                    >
                      {children}
                    </code>
                  );
                },
              }}
            >
              {message.content}
            </ReactMarkdown>
          )}

          {isStreaming && message.content && (
            <span
              className="inline-block w-1.5 h-3.5 mt-1 align-middle bg-blue-500 animate-pulse"
              aria-hidden="true"
            />
          )}
        </div>

        {showActionRow && (
          <div className="flex flex-wrap items-center gap-3 mt-1.5 pl-1">
            {showRatingBar && (
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = (message.rating || 0) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => onRate(message._id, star)}
                      title={`Rate ${star} out of 5`}
                      className={`text-sm transition cursor-pointer ${
                        filled
                          ? 'text-amber-400'
                          : isLight
                          ? 'text-zinc-300 hover:text-amber-400'
                          : 'text-zinc-600 hover:text-amber-400'
                      }`}
                    >
                      ★
                    </button>
                  );
                })}
                {message.rating && (
                  <span className="text-[11px] text-zinc-500 ml-1">
                    {message.rating}/5
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 text-[11px]">
              {showCopyButton && (
                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className={`transition cursor-pointer ${
                    isLight
                      ? 'text-zinc-500 hover:text-zinc-800'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              )}
              {showRegenerateButton && (
                <button
                  type="button"
                  onClick={() => onRegenerate(message._id)}
                  className={`transition cursor-pointer ${
                    isLight
                      ? 'text-zinc-500 hover:text-blue-600'
                      : 'text-zinc-500 hover:text-blue-400'
                  }`}
                >
                  Regenerate
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}