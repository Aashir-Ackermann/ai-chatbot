'use client';

import { useEffect, useState } from 'react';

const MAX_INSTRUCTIONS = 1000;

export default function SettingsModal({ user, onClose, onSave }) {
  const [botName, setBotName] = useState(
    user.preferences?.botName || 'AI Assistant'
  );
  const [theme, setTheme] = useState(user.preferences?.theme || 'dark');
  const [customInstructions, setCustomInstructions] = useState(
    user.preferences?.customInstructions || ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isLight = theme === 'light';

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave({
        botName: botName.trim() || 'AI Assistant',
        theme,
        customInstructions: customInstructions.trim(),
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={() => {
        if (!saving) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-xl border p-6 shadow-xl ${
          isLight
            ? 'bg-white border-zinc-200 text-zinc-900'
            : 'bg-zinc-900 border-zinc-800 text-zinc-100'
        }`}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Preferences</h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 disabled:opacity-50 text-sm cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 p-2.5 rounded-lg bg-red-950 border border-red-800 text-red-200 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm mb-1 opacity-80">
              Assistant Name
            </label>
            <input
              type="text"
              maxLength={40}
              value={botName}
              onChange={(e) => setBotName(e.target.value)}
              placeholder="AI Assistant"
              className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none focus:border-blue-500 ${
                isLight
                  ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-100'
              }`}
            />
          </div>

          <div>
            <label className="block text-sm mb-1.5 opacity-80">Theme</label>
            <div className="grid grid-cols-2 gap-2">
              {['dark', 'light'].map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTheme(option)}
                  className={`py-2 rounded-lg border text-sm capitalize transition cursor-pointer ${
                    theme === option
                      ? 'bg-blue-600 border-blue-500 text-white font-medium'
                      : isLight
                      ? 'bg-zinc-100 border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm opacity-80">
                Custom Instructions
              </label>
              <span className="text-[11px] text-zinc-500">
                {customInstructions.length}/{MAX_INSTRUCTIONS}
              </span>
            </div>
            <textarea
              rows={4}
              maxLength={MAX_INSTRUCTIONS}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Optional: Tell the assistant how you prefer answers formatted, your stack, or tone (leave blank to clear)."
              className={`w-full resize-y px-3 py-2 rounded-lg border text-sm focus:outline-none focus:border-blue-500 ${
                isLight
                  ? 'bg-zinc-50 border-zinc-300 text-zinc-900 placeholder-zinc-400'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-100 placeholder-zinc-500'
              }`}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className={`px-4 py-2 rounded-lg text-sm transition cursor-pointer disabled:opacity-50 ${
                isLight
                  ? 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}