'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function CodeBlock({ className, children }) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children).replace(/\n$/, '');
  const language = className ? className.replace('language-', '') : 'code';

  function handleCopy() {
    navigator.clipboard.writeText(codeText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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

export default function MessageBubble({ message, theme = 'dark', onRate }) {
  const isUser = message.sender === 'user';
  const isLight = theme === 'light';
  const isStreaming = Boolean(message.isStreaming);
  const isTemp = String(message._id).startsWith('temp-');

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-2xl px-4 py-3 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed bg-blue-600 text-white">
          {message.content}
        </div>
      </div>
    );
  }

  const showRatingBar = Boolean(onRate) && !isStreaming && !isTemp;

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

        {showRatingBar && (
          <div className="flex items-center gap-1 mt-1.5 pl-1">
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
      </div>
    </div>
  );
}