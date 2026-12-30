import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  Download,
  Forward,
  Inbox,
  Lock,
  Mail,
  MailOpen,
  Paperclip,
  Reply,
  ShieldAlert,
  Star,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { buildEmlExport, triggerFileDownload } from '../lib/crypto';
import { deleteMessagePermanently, seedStarterWorkspace, updateMessageTriage } from '../lib/dataService';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import {
  DecryptedMailMessage,
  FolderId,
  MailFilterTab,
  SYSTEM_LABELS,
  UserProfile,
} from '../types/mail';

export type PriorityCategory = 'primary' | 'social' | 'promotions';

interface MailWorkspaceProps {
  profile: UserProfile;
  messages: DecryptedMailMessage[];
  activeFolder: FolderId | 'starred' | 'all';
  activeLabel: string | null;
  activeCategory: PriorityCategory;
  onCategoryChange: (cat: PriorityCategory) => void;
  searchQuery: string;
  onReply: (msg: DecryptedMailMessage) => void;
  onForward: (msg: DecryptedMailMessage) => void;
  onOpenDraft: (msg: DecryptedMailMessage) => void;
  onRefreshSeed: () => Promise<void>;
  onToast: (msg: string) => void;
}

const FOLDER_TITLES: Record<FolderId | 'starred' | 'all', string> = {
  inbox: 'Primary',
  starred: 'Starred',
  all: 'All Mail',
  sent: 'Sent',
  drafts: 'Drafts',
  archive: 'Archive',
  spam: 'Spam',
  trash: 'Trash',
};

const AVATAR_PALETTE = [
  'bg-[#0B57D0] text-white',
  'bg-[#137333] text-white',
  'bg-[#B06000] text-white',
  'bg-[#8430CE] text-white',
  'bg-[#C5221F] text-white',
  'bg-[#007B83] text-white',
  'bg-[#475569] text-white',
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function classifyPriorityCategory(msg: DecryptedMailMessage): PriorityCategory {
  const lowerLabels = msg.labels.map((l) => l.toLowerCase());
  const sender = msg.senderAddress.toLowerCase();
  if (lowerLabels.includes('social') || sender.includes('team@') || sender.includes('community@')) {
    return 'social';
  }
  if (
    lowerLabels.includes('promotions') ||
    lowerLabels.includes('newsletters') ||
    lowerLabels.includes('invoices') ||
    sender.includes('receipts@') ||
    sender.includes('newsletter')
  ) {
    return 'promotions';
  }
  return 'primary';
}

export const MailWorkspace: React.FC<MailWorkspaceProps> = ({
  profile,
  messages,
  activeFolder,
  activeLabel,
  activeCategory,
  onCategoryChange,
  searchQuery,
  onReply,
  onForward,
  onOpenDraft,
  onRefreshSeed,
  onToast,
}) => {
  const [filterTab, setFilterTab] = useState<MailFilterTab>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [showLabelMenu, setShowLabelMenu] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const showCategoryTabs = activeFolder === 'inbox' && !activeLabel;

  // Unread counts per Priority Inbox category
  const categoryStats = useMemo(() => {
    const stats = { primary: 0, social: 0, promotions: 0 };
    for (const m of messages) {
      if (m.folder !== 'inbox' || m.isRead) continue;
      const cat = classifyPriorityCategory(m);
      stats[cat]++;
    }
    return stats;
  }, [messages]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (activeLabel) {
        if (!m.labels.includes(activeLabel)) return false;
      } else if (activeFolder === 'starred') {
        if (!m.isStarred || m.folder === 'trash') return false;
      } else if (activeFolder === 'all') {
        if (m.folder === 'trash' || m.folder === 'spam') return false;
      } else if (activeFolder === 'inbox') {
        if (m.folder !== 'inbox') return false;
        if (classifyPriorityCategory(m) !== activeCategory) return false;
      } else {
        if (m.folder !== activeFolder) return false;
      }

      if (filterTab === 'unread' && m.isRead) return false;
      if (filterTab === 'encrypted' && !m.isEncrypted) return false;
      if (filterTab === 'attachments' && !m.hasAttachments) return false;

      if (!q) return true;
      return (
        m.subject.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        m.senderAddress.toLowerCase().includes(q) ||
        m.recipientAddress.toLowerCase().includes(q) ||
        m.decryptedBody.toLowerCase().includes(q)
      );
    });
  }, [messages, activeFolder, activeLabel, activeCategory, filterTab, searchQuery]);

  const selectedMessage = filteredMessages.find((m) => m.id === selectedId) || null;

  const handleSelectMessage = (msg: DecryptedMailMessage) => {
    if (checkedIds.size > 0) {
      toggleChecked(msg.id);
      return;
    }
    if (msg.folder === 'drafts') {
      onOpenDraft(msg);
      return;
    }
    setSelectedId(msg.id);
    if (!msg.isRead) {
      void updateMessageTriage(profile.uid, msg.id, { isRead: true });
    }
  };

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkAction = async (action: 'read' | 'unread' | 'archive' | 'trash' | 'star') => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    await Promise.all(
      ids.map((id) => {
        if (action === 'read') return updateMessageTriage(profile.uid, id, { isRead: true });
        if (action === 'unread') return updateMessageTriage(profile.uid, id, { isRead: false });
        if (action === 'archive') return updateMessageTriage(profile.uid, id, { folder: 'archive' });
        if (action === 'star') return updateMessageTriage(profile.uid, id, { isStarred: true });
        return updateMessageTriage(profile.uid, id, { folder: 'trash' });
      })
    );
    if (selectedId && checkedIds.has(selectedId)) {
      if (action === 'archive' || action === 'trash') setSelectedId(null);
    }
    setCheckedIds(new Set());
    onToast(
      action === 'archive'
        ? `Archived ${ids.length} message${ids.length > 1 ? 's' : ''}.`
        : action === 'trash'
          ? `Moved ${ids.length} message${ids.length > 1 ? 's' : ''} to Trash.`
          : `Updated ${ids.length} message${ids.length > 1 ? 's' : ''}.`
    );
  };

  const handleToggleLabel = async (msg: DecryptedMailMessage, label: string) => {
    const next = msg.labels.includes(label)
      ? msg.labels.filter((l) => l !== label)
      : [...msg.labels, label].slice(0, 6);
    await updateMessageTriage(profile.uid, msg.id, { labels: next });
    setShowLabelMenu(false);
  };

  const handleMoveCategory = async (msg: DecryptedMailMessage, target: PriorityCategory) => {
    const cleaned = msg.labels.filter(
      (l) => !['social', 'promotions', 'newsletters', 'invoices'].includes(l.toLowerCase())
    );
    const next =
      target === 'social'
        ? [...cleaned, 'Social']
        : target === 'promotions'
          ? [...cleaned, 'Promotions']
          : cleaned;
    await updateMessageTriage(profile.uid, msg.id, { labels: next.slice(0, 6) });
    onToast(`Moved to ${target === 'primary' ? 'Primary' : target === 'social' ? 'Social' : 'Promotions'}.`);
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    try {
      await seedStarterWorkspace(profile);
      await onRefreshSeed();
      onToast('Welcome messages added to your inbox.');
    } finally {
      setSeeding(false);
    }
  };

  const currentHeading = activeLabel
    ? activeLabel
    : activeFolder === 'inbox'
      ? activeCategory === 'primary'
        ? 'Primary'
        : activeCategory === 'social'
          ? 'Social'
          : 'Promotions'
      : FOLDER_TITLES[activeFolder];

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-white dark:bg-[#111318]">
      {/* Message List Column (Full-width on mobile Gmail style, crisp split rail on large desktop) */}
      <div
        className={`${
          selectedMessage ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[430px] xl:w-[470px] shrink-0 flex-col border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111318] min-h-0`}
      >
        {/* Gmail Priority Inbox Category Tabs */}
        {showCategoryTabs && checkedIds.size === 0 && (
          <div
            role="tablist"
            aria-label="Inbox categories"
            className="grid grid-cols-3 border-b border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#111318] px-2 shrink-0"
          >
            {(
              [
                { id: 'primary', label: 'Primary', icon: Inbox, unread: categoryStats.primary },
                { id: 'social', label: 'Social', icon: Users, unread: categoryStats.social },
                { id: 'promotions', label: 'Promotions', icon: Tag, unread: categoryStats.promotions },
              ] as const
            ).map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  role="tab"
                  aria-selected={isActive}
                  type="button"
                  onClick={() => {
                    onCategoryChange(cat.id);
                    setSelectedId(null);
                  }}
                  className={`relative flex items-center justify-center gap-2 py-3 px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-[#0B57D0] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{cat.label}</span>
                  {cat.unread > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-[#0B57D0] dark:text-sky-400 font-bold">
                      {cat.unread}
                    </span>
                  )}
                  {isActive && (
                    <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-t-full bg-[#0B57D0] dark:bg-sky-400" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Bulk Selection Toolbar (replaces tabs when selecting avatars) */}
        {checkedIds.size > 0 ? (
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-[#E8F0FE] dark:bg-sky-950/60 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCheckedIds(new Set())}
                aria-label="Clear selection"
                className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {checkedIds.size} selected
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleBulkAction('archive')}
                title="Archive selected"
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                <Archive className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleBulkAction('trash')}
                title="Delete selected"
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleBulkAction('read')}
                title="Mark read"
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                <MailOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleBulkAction('unread')}
                title="Mark unread"
                className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                <Mail className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          /* Quiet sub-header matching Gmail Mobile label heading & quick filter chips */
          <div className="px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              {currentHeading}
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: 'Unread' },
                  { id: 'encrypted', label: 'Encrypted' },
                  { id: 'attachments', label: 'Files' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterTab(t.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap ${
                    filterTab === t.id
                      ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Thread List */}
        <div className="flex-1 overflow-y-auto pb-24 lg:pb-6">
          {filteredMessages.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                <Inbox className="w-6 h-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-800 dark:text-slate-100">
                Nothing in {currentHeading}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                {activeFolder === 'inbox' && messages.length === 0
                  ? 'Send your first message or add welcome emails to try out your personal mailbox.'
                  : 'Clear your search query or switch inbox tabs to view more messages.'}
              </p>
              {activeFolder === 'inbox' && messages.length === 0 && (
                <button
                  type="button"
                  onClick={() => void handleSeedSamples()}
                  disabled={seeding}
                  className="mt-5 px-4 py-2 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  {seeding ? 'Loading…' : 'Load Welcome Emails'}
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredMessages.map((msg) => {
                const isSelected = msg.id === selectedId;
                const isChecked = checkedIds.has(msg.id);
                const dateLabel = msg.createdAt ? formatRelativeDate(msg.createdAt.toDate()) : 'Now';
                const senderLabel =
                  activeFolder === 'sent' ? `To: ${msg.recipientAddress.split('@')[0]}` : msg.senderName;
                const snippetText =
                  msg.decryptionStatus === 'verified'
                    ? msg.decryptedBody.replace(/\s+/g, ' ').trim().slice(0, 120)
                    : msg.snippet;

                return (
                  <div
                    key={msg.id}
                    onClick={() => handleSelectMessage(msg)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectMessage(msg);
                      }
                    }}
                    className={`group flex items-start gap-3.5 px-4 py-3 cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-[#E8F0FE] dark:bg-sky-950/50'
                        : isSelected
                          ? 'bg-[#E8F0FE]/70 dark:bg-sky-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {/* Circular Sender Avatar (click to multi-select just like Gmail mobile) */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleChecked(msg.id);
                      }}
                      aria-label={isChecked ? 'Deselect message' : `Select message from ${msg.senderName}`}
                      className={`mt-0.5 w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold shrink-0 transition-colors ${
                        isChecked
                          ? 'bg-[#0B57D0] dark:bg-sky-500 text-white'
                          : getAvatarTone(msg.senderAddress)
                      }`}
                    >
                      {isChecked ? <Check className="w-4 h-4" /> : getInitials(senderLabel)}
                    </button>

                    {/* Message Preview Content */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={`text-[15px] leading-snug truncate ${
                            !msg.isRead
                              ? 'font-bold text-slate-950 dark:text-white'
                              : 'font-medium text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {senderLabel}
                        </span>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            !msg.isRead
                              ? 'font-bold text-[#0B57D0] dark:text-sky-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {dateLabel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-[13.5px] truncate ${
                            !msg.isRead
                              ? 'font-bold text-slate-900 dark:text-slate-50'
                              : 'font-normal text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {msg.subject}
                        </p>
                        {msg.isEncrypted && (
                          <Lock
                            className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0"
                            aria-label="End-to-end encrypted"
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[13px] text-slate-500 dark:text-slate-400 truncate">
                          {snippetText}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void updateMessageTriage(profile.uid, msg.id, { isStarred: !msg.isStarred });
                          }}
                          aria-label={msg.isStarred ? 'Unstar message' : 'Star message'}
                          className="p-0.5 -mr-1 text-slate-300 dark:text-slate-600 hover:text-amber-500 shrink-0"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              msg.isStarred ? 'fill-amber-400 text-amber-500' : ''
                            }`}
                          />
                        </button>
                      </div>

                      {(msg.hasAttachments || msg.labels.length > 0) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {msg.attachments.slice(0, 2).map((att, idx) => (
                            <span
                              key={`${att.name}-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 max-w-[160px]"
                            >
                              <Paperclip className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{att.name}</span>
                            </span>
                          ))}
                          {msg.hasAttachments && msg.attachments.length === 0 && (
                            <Paperclip className="w-3 h-3 text-slate-400" />
                          )}
                          {msg.labels.map((lbl) => (
                            <span
                              key={lbl}
                              className="text-[11px] text-slate-500 dark:text-slate-400"
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Gmail-Style Thread Reading Pane */}
      <div
        className={`${
          selectedMessage ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col bg-white dark:bg-[#111318] min-w-0 min-h-0`}
      >
        {!selectedMessage ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center bg-[#F6F8FC] dark:bg-[#0D1016]">
            <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[#0B57D0] dark:text-sky-400">
              <MailOpen className="w-7 h-7" />
            </div>
            <p className="mt-4 font-display text-base font-semibold text-slate-800 dark:text-slate-100">
              Select an email to read
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
              Messages sent to <span className="font-mono">{profile.address}</span> appear instantly here.
            </p>
          </div>
        ) : (
          <>
            {/* Reading Top Action Toolbar */}
            <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="p-2 rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Back to inbox"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    void updateMessageTriage(profile.uid, selectedMessage.id, { folder: 'archive' }).then(() => {
                      setSelectedId(null);
                      onToast('Conversation archived.');
                    })
                  }
                  title="Archive"
                  className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Archive className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedMessage.folder === 'trash') {
                      void deleteMessagePermanently(profile.uid, selectedMessage.id).then(() => {
                        setSelectedId(null);
                        onToast('Deleted permanently.');
                      });
                    } else {
                      void updateMessageTriage(profile.uid, selectedMessage.id, { folder: 'trash' }).then(() => {
                        setSelectedId(null);
                        onToast('Moved to Trash.');
                      });
                    }
                  }}
                  title={selectedMessage.folder === 'trash' ? 'Delete permanently' : 'Delete'}
                  className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateMessageTriage(profile.uid, selectedMessage.id, { isRead: false }).then(() => {
                      setSelectedId(null);
                      onToast('Marked as unread.');
                    })
                  }
                  title="Mark unread"
                  className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Mail className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateMessageTriage(profile.uid, selectedMessage.id, { folder: 'spam' }).then(() => {
                      setSelectedId(null);
                      onToast('Reported as spam.');
                    })
                  }
                  title="Report spam"
                  className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ShieldAlert className="w-4 h-4" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowLabelMenu((v) => !v)}
                    title="Move or label"
                    className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Tag className="w-4 h-4" />
                  </button>
                  {showLabelMenu && (
                    <div className="absolute right-0 top-full mt-1 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-30">
                      <p className="px-3 py-1 text-[11px] font-medium text-slate-400">Move to category</p>
                      {(['primary', 'social', 'promotions'] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            void handleMoveCategory(selectedMessage, cat);
                            setShowLabelMenu(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs capitalize text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {cat}
                        </button>
                      ))}
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      <p className="px-3 py-1 text-[11px] font-medium text-slate-400">Labels</p>
                      {SYSTEM_LABELS.map((lbl) => {
                        const checked = selectedMessage.labels.includes(lbl);
                        return (
                          <button
                            key={lbl}
                            type="button"
                            onClick={() => void handleToggleLabel(selectedMessage, lbl)}
                            className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span>{lbl}</span>
                            {checked && <Check className="w-3.5 h-3.5 text-[#0B57D0] dark:text-sky-400" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const eml = buildEmlExport(selectedMessage, selectedMessage.decryptedBody);
                    triggerFileDownload(`${selectedMessage.id}.eml`, eml, 'message/rfc822');
                    onToast('Exported .eml file.');
                  }}
                  title="Download .eml"
                  className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Thread Body */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 pb-24">
              <div className="max-w-3xl">
                {/* Subject + Star */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-normal tracking-tight text-slate-900 dark:text-slate-50 leading-snug">
                      {selectedMessage.subject}
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{selectedMessage.folder === 'inbox' ? classifyPriorityCategory(selectedMessage) : selectedMessage.folder}</span>
                      {selectedMessage.labels.length > 0 && <span>· {selectedMessage.labels.join(' · ')}</span>}
                      {selectedMessage.isEncrypted ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          · <Lock className="w-3 h-3" /> End-to-end encrypted
                        </span>
                      ) : (
                        <span>· TLS transport</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void updateMessageTriage(profile.uid, selectedMessage.id, {
                        isStarred: !selectedMessage.isStarred,
                      })
                    }
                    aria-label={selectedMessage.isStarred ? 'Unstar' : 'Star'}
                    className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Star
                      className={`w-5 h-5 ${
                        selectedMessage.isStarred ? 'fill-amber-400 text-amber-500' : ''
                      }`}
                    />
                  </button>
                </div>

                {/* Sender Metadata Row */}
                <div className="mt-6 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold shrink-0 ${getAvatarTone(
                        selectedMessage.senderAddress
                      )}`}
                    >
                      {getInitials(selectedMessage.senderName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {selectedMessage.senderName}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
                          &lt;{selectedMessage.senderAddress}&gt;
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        to{' '}
                        {selectedMessage.recipientAddress === profile.address
                          ? 'me'
                          : selectedMessage.recipientAddress}
                        {selectedMessage.ccAddress ? `, cc: ${selectedMessage.ccAddress}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {selectedMessage.createdAt
                      ? formatRelativeDate(selectedMessage.createdAt.toDate())
                      : 'Now'}
                  </span>
                </div>

                {selectedMessage.decryptionStatus === 'locked' && (
                  <div className="mt-5 p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
                    This encrypted message requires the private key stored on the device where your mailbox was created.
                  </div>
                )}

                {/* Message Body */}
                <div className="mt-6 text-[15px] leading-[1.7] text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-w-[68ch]">
                  {selectedMessage.decryptedBody}
                </div>

                {/* Attachments */}
                {selectedMessage.attachments.length > 0 && (
                  <div className="mt-7 pt-5 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
                      {selectedMessage.attachments.length} Attachment{selectedMessage.attachments.length > 1 ? 's' : ''}
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      {selectedMessage.attachments.map((att, idx) => (
                        <a
                          key={`${att.name}-${idx}`}
                          href={att.dataUrl}
                          download={att.name}
                          className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Paperclip className="w-4 h-4 text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
                              {att.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatBytes(att.size)}
                            </p>
                          </div>
                          <Download className="w-3.5 h-3.5 text-slate-500 shrink-0 ml-1" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Classic Gmail Pill Reply / Forward Row */}
                <div className="mt-8 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onReply(selectedMessage)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Reply className="w-4 h-4" />
                    <span>Reply</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onForward(selectedMessage)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Forward className="w-4 h-4" />
                    <span>Forward</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
