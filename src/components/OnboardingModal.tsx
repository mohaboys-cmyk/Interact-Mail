import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { registerInteractAccount, seedStarterWorkspace } from '../lib/dataService';
import { isValidInteractHandle, normalizeHandle } from '../lib/validation';
import { UserProfile } from '../types/mail';

interface OnboardingModalProps {
  authUser: User;
  registrationOpen?: boolean;
  defaultStarterMail?: boolean;
  onComplete: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  authUser,
  registrationOpen = true,
  defaultStarterMail = true,
  onComplete,
  onSignOut,
}) => {
  const defaultSuggestion = normalizeHandle((authUser.email || 'user').split('@')[0] || 'member');
  const [handle, setHandle] = useState(defaultSuggestion.length >= 3 ? defaultSuggestion : 'member');
  const [displayName, setDisplayName] = useState(authUser.displayName || defaultSuggestion);
  const [includeSamples, setIncludeSamples] = useState(defaultStarterMail);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!registrationOpen) {
      setError('New @interact.mail registrations are currently paused by the administrator.');
      return;
    }
    const normalized = normalizeHandle(handle);
    if (!isValidInteractHandle(normalized)) {
      setError('Use 3 to 40 lowercase letters, numbers, dots, underscores, or hyphens.');
      return;
    }
    if (!displayName.trim()) {
      setError('Please enter your display name.');
      return;
    }

    setSubmitting(true);
    try {
      const profile = await registerInteractAccount(authUser, normalized, displayName.trim());
      if (includeSamples) {
        await seedStarterWorkspace(profile);
      }
      onComplete(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register your address.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] dark:bg-[#0B0F17] flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#0F4C81]/10 dark:bg-sky-500/15 flex items-center justify-center text-[#0F4C81] dark:text-sky-400">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Claim your Interact Mail address
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Signed in as {authUser.email}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
          <div>
            <label htmlFor="interact-display-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Display name
            </label>
            <input
              id="interact-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={80}
              required
              className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              placeholder="Alex Morgan"
            />
          </div>

          <div>
            <label htmlFor="interact-handle" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Personal email handle
            </label>
            <div className="mt-1.5 flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
              <input
                id="interact-handle"
                type="text"
                value={handle}
                onChange={(e) => setHandle(normalizeHandle(e.target.value))}
                maxLength={40}
                required
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                placeholder="alex.morgan"
              />
              <span className="px-3.5 py-2.5 text-sm font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border-l border-slate-200 dark:border-slate-700 whitespace-nowrap">
                @interact.mail
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Other Interact Mail users can send end-to-end encrypted mail directly to this address.
            </p>
          </div>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSamples}
              onChange={(e) => setIncludeSamples(e.target.checked)}
              className="mt-1 rounded border-slate-300 dark:border-slate-600"
            />
            <span>
              Include starter welcome messages, sample calendar event, and contacts so my inbox is ready to explore.
            </span>
          </label>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#0F4C81] dark:text-sky-400 shrink-0 mt-0.5" />
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Creating your address automatically generates an <span className="font-mono">RSA-OAEP 2048-bit</span> keypair in your browser. Your private key stays strictly on this device.
            </p>
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Sign out
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-sm font-semibold hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              {submitting ? 'Creating mailbox…' : 'Create My Email Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
