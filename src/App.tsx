/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  Archive,
  Calendar,
  Check,
  Copy,
  FileEdit,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  PenSquare,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  Sun,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType, signInWithGoogle, signOutUser } from './lib/firebase';
import { decryptHybridMessage } from './lib/crypto';
import {
  evaluateSmartFilters,
  fetchUserProfile,
  listUserSubcollection,
  updateMessageTriage,
  updateUserPreferences,
} from './lib/dataService';
import { usePushNotifications, useTheme } from './lib/hooks';
import {
  ApiKeyRecord,
  AppConfig,
  AppSection,
  BackupRecord,
  CalendarEvent,
  Contact,
  CustomDomain,
  DecryptedMailMessage,
  FolderId,
  MailMessage,
  SecurityTab,
  SmartFilter,
  SupportTicket,
  SYSTEM_LABELS,
  TeamMember,
  UserProfile,
} from './types/mail';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { OnboardingModal } from './components/OnboardingModal';
import { classifyPriorityCategory, MailWorkspace, PriorityCategory } from './components/MailWorkspace';
import { ComposeModal } from './components/ComposeModal';
import { CalendarView } from './components/CalendarView';
import { ContactsView } from './components/ContactsView';
import { SecuritySuiteView } from './components/SecuritySuiteView';
import { CreatorAdminDashboard } from './components/CreatorAdminDashboard';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { DEFAULT_APP_CONFIG, fetchAppConfig, isCreatorUser } from './lib/adminService';

interface ComposeContext {
  open: boolean;
  to?: string;
  subject?: string;
  body?: string;
  threadId?: string;
  draft?: DecryptedMailMessage | null;
}

function InteractMailApp() {
  const { theme, setTheme, toggleTheme } = useTheme();
  const { permission: pushPermission, requestPermission: requestPushPermission, notify } = usePushNotifications();

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  // Navigation state (Gmail Priority Inbox shell)
  const [section, setSection] = useState<AppSection>('mail');
  const [activeFolder, setActiveFolder] = useState<FolderId | 'starred' | 'all'>('inbox');
  const [activeCategory, setActiveCategory] = useState<PriorityCategory>('primary');
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [securityTab, setSecurityTab] = useState<SecurityTab>('vault');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Data state
  const [rawMessages, setRawMessages] = useState<MailMessage[]>([]);
  const [decryptedMessages, setDecryptedMessages] = useState<DecryptedMailMessage[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [filters, setFilters] = useState<SmartFilter[]>([]);
  const [domains, setDomains] = useState<CustomDomain[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  // Compose & Toast state
  const [compose, setCompose] = useState<ComposeContext>({ open: false });
  const [calendarPrefill, setCalendarPrefill] = useState('');
  const [toast, setToast] = useState('');
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);

  const isCreator = isCreatorUser(authUser);

  const initialMessagesLoadedRef = useRef(false);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const filtersRef = useRef<SmartFilter[]>([]);
  filtersRef.current = filters;
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Close account popover on outside click
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [accountMenuOpen]);

  // 1. Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        setLoadingProfile(true);
        try {
          const loaded = await fetchUserProfile(user.uid);
          setProfile(loaded);
          if (loaded?.theme) {
            setTheme(loaded.theme);
          }
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to load profile.');
        } finally {
          setLoadingProfile(false);
        }
      } else {
        setProfile(null);
        setRawMessages([]);
        setDecryptedMessages([]);
        initialMessagesLoadedRef.current = false;
        seenMessageIdsRef.current.clear();
      }
      const cfg = await fetchAppConfig();
      setAppConfig(cfg);
    });
    return unsub;
  }, [setTheme]);

  // 2. Load secondary collections on demand (quota-efficient getDocs)
  const refreshSecondaryData = useCallback(async () => {
    const uid = profile?.uid;
    if (!uid) return;
    const [cnt, evt, flt, dom, mem, key, bkp, tkt] = await Promise.all([
      listUserSubcollection<Contact>(uid, 'contacts', 100),
      listUserSubcollection<CalendarEvent>(uid, 'events', 100),
      listUserSubcollection<SmartFilter>(uid, 'filters', 50),
      listUserSubcollection<CustomDomain>(uid, 'domains', 30),
      listUserSubcollection<TeamMember>(uid, 'teamMembers', 50),
      listUserSubcollection<ApiKeyRecord>(uid, 'apiKeys', 30),
      listUserSubcollection<BackupRecord>(uid, 'backups', 30),
      listUserSubcollection<SupportTicket>(uid, 'supportTickets', 50),
    ]);
    setContacts(cnt);
    setEvents(evt);
    setFilters(flt);
    setDomains(dom);
    setTeamMembers(mem);
    setApiKeys(key);
    setBackups(bkp);
    setTickets(tkt);
  }, [profile?.uid]);

  useEffect(() => {
    if (profile?.uid) {
      void refreshSecondaryData();
    }
  }, [profile?.uid, refreshSecondaryData]);

  // 3. Real-time Mailbox listener (single bounded onSnapshot)
  const uid = profile?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;
    const path = `users/${uid}/messages`;
    const q = query(
      collection(db, 'users', uid, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs: MailMessage[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MailMessage, 'id'>),
        }));

        if (initialMessagesLoadedRef.current) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added' && !seenMessageIdsRef.current.has(change.doc.id)) {
              const incoming = { id: change.doc.id, ...(change.doc.data() as Omit<MailMessage, 'id'>) };
              if (incoming.folder === 'inbox' && !incoming.isRead) {
                const title = `New mail from ${incoming.senderName}`;
                showToast(`${title}: ${incoming.subject}`);
                notify(title, incoming.subject);

                if (filtersRef.current.length > 0) {
                  const res = evaluateSmartFilters(incoming, filtersRef.current);
                  const needsUpdate =
                    res.labels.length > 0 ||
                    res.isStarred ||
                    res.folder !== 'inbox' ||
                    res.isRead;
                  if (needsUpdate) {
                    const mergedLabels = Array.from(new Set([...incoming.labels, ...res.labels])).slice(0, 6);
                    void updateMessageTriage(uid, incoming.id, {
                      labels: mergedLabels,
                      isStarred: incoming.isStarred || res.isStarred,
                      folder: res.folder,
                      isRead: res.isRead,
                    });
                  }
                }
              }
            }
          });
        }

        docs.forEach((d) => seenMessageIdsRef.current.add(d.id));
        initialMessagesLoadedRef.current = true;
        setRawMessages(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, uid, notify, showToast]);

  // 4. Client-side Zero-Knowledge Decryption pipeline
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void Promise.all(
      rawMessages.map(async (m): Promise<DecryptedMailMessage> => {
        if (!m.isEncrypted || !m.encryptedKey || !m.iv) {
          return { ...m, decryptedBody: m.body, decryptionStatus: 'tls' };
        }
        const plain = await decryptHybridMessage(m.body, m.encryptedKey, m.iv, uid);
        if (plain !== null) {
          return { ...m, decryptedBody: plain, decryptionStatus: 'verified' };
        }
        return {
          ...m,
          decryptedBody: 'Unable to decrypt with the key on this browser.',
          decryptionStatus: 'locked',
        };
      })
    ).then((results) => {
      if (!cancelled) setDecryptedMessages(results);
    });
    return () => {
      cancelled = true;
    };
  }, [rawMessages, uid]);

  const counts = useMemo(() => {
    let primary = 0;
    let social = 0;
    let promotions = 0;
    let drafts = 0;
    let starred = 0;
    for (const m of decryptedMessages) {
      if (m.folder === 'inbox' && !m.isRead) {
        const cat = classifyPriorityCategory(m);
        if (cat === 'primary') primary++;
        else if (cat === 'social') social++;
        else promotions++;
      }
      if (m.folder === 'drafts') drafts++;
      if (m.isStarred && m.folder !== 'trash') starred++;
    }
    return { primary, social, promotions, drafts, starred };
  }, [decryptedMessages]);

  const handleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    await signOutUser();
    setSection('mail');
    setActiveFolder('inbox');
    setActiveCategory('primary');
    setActiveLabel(null);
  };

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    toggleTheme();
    if (profile) {
      setProfile({ ...profile, theme: next });
      void updateUserPreferences(profile.uid, { theme: next });
    }
  };

  const handleCopyAddress = () => {
    if (!profile) return;
    void navigator.clipboard.writeText(profile.address);
    setCopiedAddress(true);
    showToast(`Copied ${profile.address}`);
    setTimeout(() => setCopiedAddress(false), 1800);
  };

  // Loading gate
  if (!authReady || loadingProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FC] dark:bg-[#0D1016]">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Interact Mail</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Opening your mailbox…</p>
        </div>
      </div>
    );
  }

  // Signed-out Landing Page
  if (!authUser) {
    return (
      <>
        <LandingPage
          onSignIn={handleSignIn}
          signingIn={signingIn}
          authError={authError}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
        <OfflineBanner />
      </>
    );
  }

  // First-time @interact.mail handle registration
  if (!profile) {
    return (
      <>
        <OnboardingModal
          authUser={authUser}
          registrationOpen={isCreator || appConfig.registrationOpen}
          defaultStarterMail={appConfig.defaultStarterMail}
          onComplete={(created) => {
            setProfile(created);
            showToast(`Your mailbox ${created.address} is ready`);
          }}
          onSignOut={handleSignOut}
        />
        <OfflineBanner />
      </>
    );
  }

  const userInitial = (profile.displayName || profile.handle || 'U').slice(0, 1).toUpperCase();

  const selectPriorityView = (cat: PriorityCategory) => {
    setSection('mail');
    setActiveLabel(null);
    setActiveFolder('inbox');
    setActiveCategory(cat);
    setMobileMenuOpen(false);
  };

  const drawerContent = (
    <div className="h-full flex flex-col bg-white dark:bg-[#111318] md:bg-[#F6F8FC] md:dark:bg-[#0D1016]">
      {/* Brand Header */}
      <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Interact Mail
          </p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {profile.address}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Navigation (Gmail Mobile Drawer Order) */}
      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-4">
        {/* Priority Inbox Categories */}
        <div className="space-y-0.5 pt-1">
          {(
            [
              { id: 'primary', label: 'Primary', icon: Inbox, count: counts.primary },
              { id: 'social', label: 'Social', icon: Users, count: counts.social },
              { id: 'promotions', label: 'Promotions', icon: Tag, count: counts.promotions },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active =
              section === 'mail' && !activeLabel && activeFolder === 'inbox' && activeCategory === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectPriorityView(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-full text-sm transition-colors ${
                  active
                    ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 font-medium'
                }`}
              >
                <span className="flex items-center gap-3.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.count > 0 && (
                  <span className="font-mono text-xs tabular-nums">{item.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* All Labels / Folders */}
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5">
          <p className="px-4 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">All mail &amp; folders</p>
          {(
            [
              { id: 'starred', label: 'Starred', icon: Star, count: counts.starred },
              { id: 'sent', label: 'Sent', icon: Send, count: 0 },
              { id: 'drafts', label: 'Drafts', icon: FileEdit, count: counts.drafts },
              { id: 'all', label: 'All mail', icon: Mail, count: 0 },
              { id: 'archive', label: 'Archive', icon: Archive, count: 0 },
              { id: 'spam', label: 'Spam', icon: ShieldAlert, count: 0 },
              { id: 'trash', label: 'Trash', icon: Trash2, count: 0 },
            ] as const
          ).map((f) => {
            const Icon = f.icon;
            const active = section === 'mail' && !activeLabel && activeFolder === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setSection('mail');
                  setActiveLabel(null);
                  setActiveFolder(f.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 px-4 py-2 rounded-full text-sm transition-colors ${
                  active
                    ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 font-medium'
                }`}
              >
                <span className="flex items-center gap-3.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{f.label}</span>
                </span>
                {f.count > 0 && (
                  <span className="font-mono text-xs tabular-nums">{f.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Custom Labels */}
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5">
          <p className="px-4 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">Labels</p>
          {SYSTEM_LABELS.map((lbl) => {
            const active = section === 'mail' && activeLabel === lbl;
            return (
              <button
                key={lbl}
                type="button"
                onClick={() => {
                  setSection('mail');
                  setActiveLabel(lbl);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3.5 px-4 py-2 rounded-full text-sm transition-colors ${
                  active
                    ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 font-medium'
                }`}
              >
                <Tag className="w-4 h-4 shrink-0 text-slate-400" />
                <span>{lbl}</span>
              </button>
            );
          })}
        </div>

        {/* Integrated Apps & Admin */}
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5">
          <p className="px-4 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">Workspace</p>
          {(
            [
              { id: 'calendar', label: 'Calendar', icon: Calendar },
              { id: 'contacts', label: 'Contacts', icon: Users },
              { id: 'security', label: 'Security & Admin', icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3.5 px-4 py-2 rounded-full text-sm transition-colors ${
                  active
                    ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 font-medium'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
          {isCreator && (
            <button
              type="button"
              onClick={() => {
                setSection('admin');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3.5 px-4 py-2 rounded-full text-sm transition-colors ${
                section === 'admin'
                  ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100 font-semibold'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 font-medium'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="truncate">Creator Dashboard</span>
            </button>
          )}
        </div>
      </nav>

      {/* Bottom Controls */}
      <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={handleToggleTheme}
          className="w-full flex items-center gap-3 px-4 py-2 rounded-full text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen flex flex-col bg-[#F6F8FC] dark:bg-[#0D1016] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Unified Gmail-Style Top Search Bar Header */}
      <header className="px-3 sm:px-4 py-2.5 shrink-0 z-30">
        <div className="flex items-center justify-between gap-3">
          {/* Desktop Brand / Toggle + Mobile Menu inside unified pill */}
          <div className="flex items-center gap-2 flex-1 max-w-2xl">
            <div className="w-full flex items-center gap-2 rounded-full bg-white dark:bg-[#1E222A] shadow-sm border border-slate-200/80 dark:border-slate-700/70 px-2 py-1.5">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) {
                    setMobileMenuOpen(true);
                  } else {
                    setDesktopSidebarOpen((v) => !v);
                  }
                }}
                aria-label="Toggle navigation menu"
                className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/70 shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>

              <Search className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (section !== 'mail') setSection('mail');
                }}
                placeholder="Search in mail"
                aria-label="Search in mail"
                className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none py-1"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {/* Account Avatar Trigger inside right side of pill (Gmail Mobile pattern) */}
              <div className="relative shrink-0" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-label="Open mail account menu"
                  className="w-8 h-8 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-xs font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
                >
                  {userInitial}
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 top-full mt-2.5 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-[#1E222A] border border-slate-200 dark:border-slate-700 shadow-2xl p-4 z-50">
                    <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-700/80">
                      <div className="w-11 h-11 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-base font-semibold flex items-center justify-center shrink-0">
                        {userInitial}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {profile.displayName}
                        </p>
                        <p className="font-mono text-xs text-slate-600 dark:text-slate-300 truncate">
                          {profile.address}
                        </p>
                      </div>
                    </div>

                    <div className="py-2.5 space-y-1 text-xs">
                      <button
                        type="button"
                        onClick={handleCopyAddress}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        <span className="flex items-center gap-2.5">
                          {copiedAddress ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
                          <span>Copy my email address</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setCompose({
                            open: true,
                            to: profile.address,
                            subject: 'Test encrypted email',
                            body: `Hello from ${profile.address}!\n\nThis message verifies that sending, receiving, and local decryption are working inside Interact Mail.`,
                          });
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        <Send className="w-4 h-4 text-slate-500" />
                        <span>Send test email to myself</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setSecurityTab('vault');
                          setSection('security');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        <KeyRound className="w-4 h-4 text-slate-500" />
                        <span>Manage account &amp; security</span>
                      </button>
                      {isCreator && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setSection('admin');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[#0B57D0] dark:text-sky-400 font-medium"
                        >
                          <LayoutDashboard className="w-4 h-4" />
                          <span>Creator Dashboard</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleTheme}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {theme === 'dark' ? <Sun className="w-4 h-4 text-slate-500" /> : <Moon className="w-4 h-4 text-slate-500" />}
                        <span>{theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}</span>
                      </button>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700/80 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        Key {profile.keyFingerprint.slice(0, 14)}…
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Quiet right-side desktop quick link to provider settings */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 hidden xl:inline">
              {profile.address}
            </span>
            <button
              type="button"
              onClick={() => setSection(section === 'calendar' ? 'mail' : 'calendar')}
              title="Calendar"
              className={`p-2 rounded-full transition-colors ${
                section === 'calendar'
                  ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <Calendar className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSection(section === 'contacts' ? 'mail' : 'contacts')}
              title="Contacts"
              className={`p-2 rounded-full transition-colors ${
                section === 'contacts'
                  ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSection(section === 'security' ? 'mail' : 'security')}
              title="Security & Admin"
              className={`p-2 rounded-full transition-colors ${
                section === 'security'
                  ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </button>
            {isCreator && (
              <button
                type="button"
                onClick={() => setSection(section === 'admin' ? 'mail' : 'admin')}
                title="Creator Dashboard"
                className={`p-2 rounded-full transition-colors ${
                  section === 'admin'
                    ? 'bg-[#C2E7FF] dark:bg-sky-900/70 text-[#001D35] dark:text-sky-100'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                <LayoutDashboard className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Optional Global Maintenance / Announcement Banner managed by Creator */}
      {(appConfig.maintenanceMode || appConfig.announcement) && (
        <div className="px-4 py-2 bg-[#E8F0FE] dark:bg-sky-950/60 border-b border-[#C2E7FF] dark:border-sky-900 text-xs text-[#001D35] dark:text-sky-100 flex items-center justify-center text-center shrink-0">
          {appConfig.maintenanceMode
            ? appConfig.announcement || 'Scheduled maintenance is underway. Cached mail remains accessible offline.'
            : appConfig.announcement}
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="w-[290px] max-w-[82vw] h-full shadow-2xl">{drawerContent}</div>
            <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Desktop Collapsible Drawer Rail */}
        {desktopSidebarOpen && (
          <aside className="hidden md:block w-[256px] shrink-0 h-full">{drawerContent}</aside>
        )}

        {/* Rounded Main Content Card (authentic Gmail web/mobile aesthetic) */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden md:mr-3 md:mb-3 md:rounded-2xl md:border md:border-slate-200/80 md:dark:border-slate-800 bg-white dark:bg-[#111318] shadow-sm">
          {section === 'mail' && (
            <MailWorkspace
              profile={profile}
              messages={decryptedMessages}
              activeFolder={activeFolder}
              activeLabel={activeLabel}
              activeCategory={activeCategory}
              onCategoryChange={setActiveCategory}
              searchQuery={searchQuery}
              onReply={(msg) =>
                setCompose({
                  open: true,
                  to: msg.senderAddress,
                  subject: msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`,
                  body: `\n\n--- On ${msg.createdAt ? msg.createdAt.toDate().toLocaleString() : 'earlier'}, ${msg.senderName} wrote:\n${msg.decryptedBody}`,
                  threadId: msg.threadId,
                })
              }
              onForward={(msg) =>
                setCompose({
                  open: true,
                  to: '',
                  subject: msg.subject.startsWith('Fwd:') ? msg.subject : `Fwd: ${msg.subject}`,
                  body: `\n\n--- Forwarded message ---\nFrom: ${msg.senderName} <${msg.senderAddress}>\nSubject: ${msg.subject}\n\n${msg.decryptedBody}`,
                })
              }
              onOpenDraft={(msg) =>
                setCompose({
                  open: true,
                  draft: msg,
                })
              }
              onRefreshSeed={refreshSecondaryData}
              onToast={showToast}
            />
          )}

          {section === 'calendar' && (
            <CalendarView
              profile={profile}
              events={events}
              prefillTitle={calendarPrefill}
              onRefresh={async () => {
                setCalendarPrefill('');
                await refreshSecondaryData();
              }}
            />
          )}

          {section === 'contacts' && (
            <ContactsView
              profile={profile}
              contacts={contacts}
              onComposeTo={(email) => setCompose({ open: true, to: email })}
              onScheduleWith={(title) => {
                setCalendarPrefill(title);
                setSection('calendar');
              }}
              onRefresh={refreshSecondaryData}
            />
          )}

          {section === 'security' && (
            <SecuritySuiteView
              profile={profile}
              messages={rawMessages}
              contacts={contacts}
              events={events}
              filters={filters}
              domains={domains}
              teamMembers={teamMembers}
              apiKeys={apiKeys}
              backups={backups}
              tickets={tickets}
              activeTab={securityTab}
              onChangeTab={setSecurityTab}
              onProfileUpdate={(patch) => setProfile((prev) => (prev ? { ...prev, ...patch } : prev))}
              onRefreshAll={refreshSecondaryData}
              pushPermission={pushPermission}
              onRequestPushPermission={requestPushPermission}
              onToast={showToast}
            />
          )}

          {section === 'admin' && isCreator && (
            <CreatorAdminDashboard
              appConfig={appConfig}
              onAppConfigSaved={(next) => setAppConfig(next)}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Gmail-Style Floating Compose Button (FAB) */}
      {!compose.open && section !== 'admin' && (
        <button
          type="button"
          onClick={() => setCompose({ open: true })}
          className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2.5 px-5 py-3.5 rounded-2xl bg-[#C2E7FF] dark:bg-sky-700 text-[#001D35] dark:text-white text-sm font-semibold shadow-lg hover:shadow-xl hover:brightness-95 transition-all"
        >
          <PenSquare className="w-5 h-5" />
          <span>Compose</span>
        </button>
      )}

      {/* Compose Drawer / Modal */}
      {compose.open && (
        <ComposeModal
          profile={profile}
          contacts={contacts}
          initialTo={compose.to}
          initialSubject={compose.subject}
          initialBody={compose.body}
          initialDraft={compose.draft}
          threadId={compose.threadId}
          onClose={() => setCompose({ open: false })}
          onSent={({ deliveredToInteractUser, encrypted }) => {
            if (deliveredToInteractUser) {
              showToast(
                encrypted
                  ? 'Encrypted email delivered to recipient inbox.'
                  : 'Email delivered to recipient inbox.'
              );
            } else {
              showToast('Email saved to Sent.');
            }
          }}
          onDraftSaved={() => showToast('Draft saved.')}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-sm rounded-lg bg-[#202124] dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 text-xs font-medium shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}

      <OfflineBanner />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <InteractMailApp />
    </ErrorBoundary>
  );
}
