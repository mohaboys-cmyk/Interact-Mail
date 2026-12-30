import React, { useEffect, useRef, useState } from 'react';
import { Lock, Paperclip, Send, Shield, Trash2, X } from 'lucide-react';
import { lookupDirectoryHandle, saveDraftMessage, sendEmailMessage } from '../lib/dataService';
import { extractInteractHandleFromAddress, formatBytes, isValidEmailAddress, VALIDATION_LIMITS } from '../lib/validation';
import { AttachmentItem, Contact, DecryptedMailMessage, UserProfile } from '../types/mail';

interface ComposeModalProps {
  profile: UserProfile;
  contacts: Contact[];
  initialTo?: string;
  initialSubject?: string;
  initialBody?: string;
  initialDraft?: DecryptedMailMessage | null;
  threadId?: string;
  onClose: () => void;
  onSent: (info: { deliveredToInteractUser: boolean; encrypted: boolean }) => void;
  onDraftSaved: () => void;
}

export const ComposeModal: React.FC<ComposeModalProps> = ({
  profile,
  contacts,
  initialTo = '',
  initialSubject = '',
  initialBody = '',
  initialDraft = null,
  threadId,
  onClose,
  onSent,
  onDraftSaved,
}) => {
  const [to, setTo] = useState(initialDraft?.recipientAddress || initialTo);
  const [cc, setCc] = useState(initialDraft?.ccAddress || '');
  const [showCc, setShowCc] = useState(Boolean(initialDraft?.ccAddress));
  const [subject, setSubject] = useState(initialDraft?.subject || initialSubject);
  const [body, setBody] = useState(initialDraft?.decryptedBody || initialBody);
  const [attachments, setAttachments] = useState<AttachmentItem[]>(initialDraft?.attachments || []);
  const [useE2EE, setUseE2EE] = useState(true);
  const [recipientVerifiedKey, setRecipientVerifiedKey] = useState<string | null>(null);
  const [checkingRecipient, setCheckingRecipient] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState<string | undefined>(initialDraft?.id);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Check if recipient is a registered Interact Mail user with a public key
  useEffect(() => {
    const handle = extractInteractHandleFromAddress(to);
    if (!handle) {
      setRecipientVerifiedKey(null);
      return;
    }
    let cancelled = false;
    setCheckingRecipient(true);
    const timer = setTimeout(() => {
      void lookupDirectoryHandle(handle)
        .then((entry) => {
          if (!cancelled) {
            setRecipientVerifiedKey(entry?.keyFingerprint || null);
          }
        })
        .catch(() => {
          if (!cancelled) setRecipientVerifiedKey(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingRecipient(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [to]);

  const matchingContacts =
    to.trim().length > 0 && !to.includes('@')
      ? contacts.filter(
          (c) =>
            c.name.toLowerCase().includes(to.toLowerCase()) ||
            c.email.toLowerCase().includes(to.toLowerCase())
        ).slice(0, 4)
      : [];

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const current = [...attachments];
    Array.from(files).forEach((file) => {
      if (current.length >= VALIDATION_LIMITS.attachmentsMaxCount) {
        setError(`Maximum ${VALIDATION_LIMITS.attachmentsMaxCount} attachments per message.`);
        return;
      }
      if (file.size > VALIDATION_LIMITS.attachmentMaxBytes) {
        setError(`"${file.name}" exceeds the ${formatBytes(VALIDATION_LIMITS.attachmentMaxBytes)} inline limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (dataUrl.length > VALIDATION_LIMITS.attachmentDataUrlMax) {
          setError(`"${file.name}" encoded size is too large for inline storage.`);
          return;
        }
        setAttachments((prev) =>
          prev.length < VALIDATION_LIMITS.attachmentsMaxCount
            ? [
                ...prev,
                {
                  name: file.name.slice(0, VALIDATION_LIMITS.attachmentNameMax),
                  type: (file.type || 'application/octet-stream').slice(0, VALIDATION_LIMITS.attachmentTypeMax),
                  size: file.size,
                  dataUrl,
                },
              ]
            : prev
        );
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSaveDraft = async () => {
    setError('');
    setSavingDraft(true);
    try {
      const savedId = await saveDraftMessage(profile, {
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim() || '(Draft)',
        body,
        useE2EE: false,
        attachments,
        draftId,
        threadId,
      });
      setDraftId(savedId);
      onDraftSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isValidEmailAddress(to)) {
      setError('Enter a valid recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setError('Please add a subject line.');
      return;
    }

    setSending(true);
    try {
      const res = await sendEmailMessage(profile, {
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        body,
        useE2EE,
        attachments,
        draftId,
        threadId,
      });
      onSent(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center sm:justify-end sm:p-6 bg-black/40"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="w-full sm:max-w-xl h-[92vh] sm:h-[640px] flex flex-col bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-t-xl sm:rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {initialDraft ? 'Edit Draft' : 'New Message'}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              · from {profile.address}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSend(e)} className="flex-1 flex flex-col min-h-0">
          {/* Recipient fields */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
            <div className="relative px-5 py-2.5 flex items-center gap-3">
              <label htmlFor="compose-to" className="text-xs font-medium text-slate-500 dark:text-slate-400 w-10 shrink-0">
                To
              </label>
              <input
                id="compose-to"
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="colleague@interact.mail"
                className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                autoComplete="off"
              />
              {!showCc && (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
                >
                  Cc
                </button>
              )}
              {matchingContacts.length > 0 && (
                <div className="absolute left-5 right-5 top-full mt-1 z-50 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {matchingContacts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setTo(c.email)}
                      className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100">{c.name}</span>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">{c.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showCc && (
              <div className="px-5 py-2.5 flex items-center gap-3">
                <label htmlFor="compose-cc" className="text-xs font-medium text-slate-500 dark:text-slate-400 w-10 shrink-0">
                  Cc
                </label>
                <input
                  id="compose-cc"
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="Optional Cc addresses"
                  className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            )}

            <div className="px-5 py-2.5 flex items-center gap-3">
              <label htmlFor="compose-subject" className="text-xs font-medium text-slate-500 dark:text-slate-400 w-10 shrink-0">
                Subj
              </label>
              <input
                id="compose-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={VALIDATION_LIMITS.subjectMax}
                placeholder="Subject line"
                className="flex-1 min-w-0 bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            {/* Encryption status bar */}
            <div className="px-5 py-2 flex items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-900/40">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                {useE2EE && recipientVerifiedKey ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">
                      E2EE verified · <span className="font-mono">{recipientVerifiedKey.slice(0, 14)}…</span>
                    </span>
                  </>
                ) : checkingRecipient ? (
                  <span>Checking recipient encryption key…</span>
                ) : (
                  <>
                    <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">
                      TLS transport {extractInteractHandleFromAddress(to) ? '(recipient key not registered)' : '(external address)'}
                    </span>
                  </>
                )}
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useE2EE}
                  onChange={(e) => setUseE2EE(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Encrypt</span>
              </label>
            </div>
          </div>

          {/* Body */}
          <div className={`flex-1 flex flex-col min-h-0 p-5 ${dragActive ? 'bg-[#0F4C81]/5 dark:bg-sky-500/10' : ''}`}>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={VALIDATION_LIMITS.bodyMax}
              placeholder={dragActive ? 'Drop files to attach…' : 'Write your message…'}
              className="flex-1 w-full resize-none bg-transparent text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />

            {/* Attachments list */}
            {attachments.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="flex items-center justify-between gap-3 text-xs py-1.5 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate text-slate-800 dark:text-slate-200">{att.name}</span>
                      <span className="font-mono text-slate-500 tabular-nums shrink-0">{formatBytes(att.size)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${att.name}`}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {error && (
              <p className="mt-2 text-xs text-red-700 dark:text-red-400" role="alert">
                {error}
              </p>
            )}
          </div>

          {/* Footer Toolbar */}
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/60">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <Paperclip className="w-3.5 h-3.5" />
                <span>Attach</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                disabled={savingDraft}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
              >
                {savingDraft ? 'Saving…' : 'Save draft'}
              </button>
            </div>

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Sending…' : 'Send'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
