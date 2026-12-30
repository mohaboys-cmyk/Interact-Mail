import React, { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Database,
  Download,
  Filter,
  Globe,
  Headphones,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  addCustomDomain,
  addTeamMember,
  createApiKeyRecord,
  createSupportTicket,
  markDomainVerified,
  recordBackupSnapshot,
  removeCustomDomain,
  removeSmartFilter,
  removeTeamMember,
  resolveSupportTicket,
  revokeApiKeyRecord,
  rotateUserKeys,
  saveSmartFilter,
  toggleSmartFilter,
  updateBackupPreferences,
  updateSsoSettings,
  updateTeamMemberRole,
  updateUserPreferences,
} from '../lib/dataService';
import {
  encryptVaultBackup,
  generateApiSecret,
  loadPrivateKeyLocally,
  sha256Hex,
  triggerFileDownload,
} from '../lib/crypto';
import { formatBytes } from '../lib/validation';
import {
  ApiKeyRecord,
  BackupRecord,
  CalendarEvent,
  Contact,
  CustomDomain,
  MailMessage,
  SecurityTab,
  SmartFilter,
  SupportTicket,
  SYSTEM_LABELS,
  TeamMember,
  UserProfile,
} from '../types/mail';

interface SecuritySuiteViewProps {
  profile: UserProfile;
  messages: MailMessage[];
  contacts: Contact[];
  events: CalendarEvent[];
  filters: SmartFilter[];
  domains: CustomDomain[];
  teamMembers: TeamMember[];
  apiKeys: ApiKeyRecord[];
  backups: BackupRecord[];
  tickets: SupportTicket[];
  activeTab: SecurityTab;
  onChangeTab: (tab: SecurityTab) => void;
  onProfileUpdate: (patch: Partial<UserProfile>) => void;
  onRefreshAll: () => Promise<void>;
  pushPermission: NotificationPermission;
  onRequestPushPermission: () => Promise<NotificationPermission>;
  onToast: (msg: string) => void;
}

const TABS: { id: SecurityTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'vault', label: 'Vault & Filters', icon: KeyRound },
  { id: 'domains', label: 'Domains', icon: Globe },
  { id: 'rbac', label: 'RBAC & SSO', icon: Users },
  { id: 'backups', label: 'Backups', icon: Database },
  { id: 'compliance', label: 'Compliance', icon: ShieldCheck },
  { id: 'api', label: 'API Docs', icon: Terminal },
  { id: 'support', label: 'Support', icon: Headphones },
];

const DOCKER_SNIPPET = `services:
  interact-mail:
    image: ghcr.io/interact-mail/server:2.4
    ports:
      - "443:8443"
      - "993:993"
      - "587:587"
    environment:
      - ZERO_KNOWLEDGE_STORAGE=true
      - SMTP_TLS_POLICY=strict
      - DAILY_BACKUP_CRON="0 2 * * *"
    volumes:
      - ./vault:/var/lib/interact/vault`;

export const SecuritySuiteView: React.FC<SecuritySuiteViewProps> = ({
  profile,
  messages,
  contacts,
  events,
  filters,
  domains,
  teamMembers,
  apiKeys,
  backups,
  tickets,
  activeTab,
  onChangeTab,
  onProfileUpdate,
  onRefreshAll,
  pushPermission,
  onRequestPushPermission,
  onToast,
}) => {
  const [copiedId, setCopiedId] = useState('');
  const [supportImgFailed, setSupportImgFailed] = useState(false);

  // Vault state
  const [rotating, setRotating] = useState(false);
  const [newFilterName, setNewFilterName] = useState('');
  const [newFilterField, setNewFilterField] = useState<SmartFilter['matchField']>('subject');
  const [newFilterValue, setNewFilterValue] = useState('');
  const [newFilterAction, setNewFilterAction] = useState<SmartFilter['action']>('label');
  const [newFilterLabel, setNewFilterLabel] = useState<string>(SYSTEM_LABELS[0]);

  // Domain state
  const [domainInput, setDomainInput] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);

  // RBAC & SSO state
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<TeamMember['role']>('Member');
  const [ssoEnabled, setSsoEnabled] = useState(profile.ssoEnabled);
  const [ssoProvider, setSsoProvider] = useState<UserProfile['ssoProvider']>(profile.ssoProvider);
  const [ssoEntityId, setSsoEntityId] = useState(profile.ssoEntityId);
  const [ssoMetadataUrl, setSsoMetadataUrl] = useState(profile.ssoMetadataUrl);

  // Backups state
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupFreq, setBackupFreq] = useState<UserProfile['backupFrequency']>(profile.backupFrequency);
  const [backupEnabled, setBackupEnabled] = useState(profile.backupEnabled);
  const [runningBackup, setRunningBackup] = useState(false);

  // API state
  const [apiKeyName, setApiKeyName] = useState('');
  const [apiKeyScope, setApiKeyScope] = useState<ApiKeyRecord['scope']>('mail:send');
  const [revealedSecret, setRevealedSecret] = useState('');
  const [codeLang, setCodeLang] = useState<'curl' | 'ts'>('curl');

  // Support state
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState<SupportTicket['category']>('Encryption');
  const [ticketPriority, setTicketPriority] = useState<SupportTicket['priority']>('High');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const hasLocalPrivateKey = Boolean(loadPrivateKeyLocally(profile.uid));

  const copyText = (id: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1600);
  };

  const handleRotateKeys = async () => {
    setRotating(true);
    try {
      const updated = await rotateUserKeys(profile);
      onProfileUpdate(updated);
      onToast('RSA-OAEP keypair rotated and published to directory.');
    } finally {
      setRotating(false);
    }
  };

  const handleExportRecovery = () => {
    const priv = loadPrivateKeyLocally(profile.uid);
    const payload = JSON.stringify(
      {
        account: profile.address,
        fingerprint: profile.keyFingerprint,
        publicKeySpki: profile.publicKeySpki,
        privateKeyAvailableOnDevice: Boolean(priv),
        exportedAt: new Date().toISOString(),
        note: 'Store offline in a secure password manager.',
      },
      null,
      2
    );
    triggerFileDownload(`interact-mail-public-recovery-${profile.handle}.json`, payload, 'application/json');
    onToast('Recovery metadata exported.');
  };

  const handleAddFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilterName.trim() || !newFilterValue.trim()) return;
    await saveSmartFilter(profile.uid, {
      name: newFilterName.trim(),
      matchField: newFilterField,
      matchValue: newFilterValue.trim(),
      action: newFilterAction,
      targetLabel: newFilterAction === 'label' ? newFilterLabel : '',
      enabled: true,
    });
    setNewFilterName('');
    setNewFilterValue('');
    await onRefreshAll();
    onToast('Smart filter created.');
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim() || !domainInput.includes('.')) return;
    setAddingDomain(true);
    try {
      await addCustomDomain(profile.uid, domainInput.trim());
      setDomainInput('');
      await onRefreshAll();
      onToast('Domain added. Publish the DNS records below to verify ownership.');
    } finally {
      setAddingDomain(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim() || !memberEmail.trim()) return;
    await addTeamMember(profile.uid, {
      name: memberName.trim(),
      email: memberEmail.trim(),
      role: memberRole,
    });
    setMemberName('');
    setMemberEmail('');
    await onRefreshAll();
    onToast('Team member invited.');
  };

  const handleSaveSso = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSsoSettings(profile.uid, ssoEnabled, ssoEntityId, ssoMetadataUrl, ssoProvider);
    onProfileUpdate({ ssoEnabled, ssoEntityId, ssoMetadataUrl, ssoProvider });
    onToast('SSO integration settings saved.');
  };

  const handleRunEncryptedBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (backupPassphrase.length < 8) {
      onToast('Use a passphrase of at least 8 characters to encrypt your backup.');
      return;
    }
    setRunningBackup(true);
    try {
      const snapshotJson = JSON.stringify({
        account: profile.address,
        exportedAt: new Date().toISOString(),
        messagesCount: messages.length,
        contacts,
        events,
        filters,
        messages: messages.map((m) => ({
          id: m.id,
          senderAddress: m.senderAddress,
          recipientAddress: m.recipientAddress,
          subject: m.subject,
          folder: m.folder,
          body: m.body,
          isEncrypted: m.isEncrypted,
        })),
      });
      const { payload, checksum } = await encryptVaultBackup(snapshotJson, backupPassphrase);
      await recordBackupSnapshot(
        profile.uid,
        `Encrypted Snapshot ${new Date().toISOString().slice(0, 10)}`,
        messages.length + contacts.length + events.length,
        payload.length,
        checksum
      );
      triggerFileDownload(
        `interact-mail-vault-${new Date().toISOString().slice(0, 10)}.json`,
        payload,
        'application/json'
      );
      setBackupPassphrase('');
      await onRefreshAll();
      onToast('Encrypted backup downloaded and logged.');
    } finally {
      setRunningBackup(false);
    }
  };

  const handleSaveBackupPolicy = async () => {
    await updateBackupPreferences(profile.uid, backupEnabled, backupFreq);
    onProfileUpdate({ backupEnabled, backupFrequency: backupFreq });
    onToast('Backup schedule updated.');
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyName.trim()) return;
    const { rawKey, prefix } = generateApiSecret();
    const hash = await sha256Hex(rawKey);
    await createApiKeyRecord(profile.uid, apiKeyName.trim(), prefix, hash, apiKeyScope);
    setRevealedSecret(rawKey);
    setApiKeyName('');
    await onRefreshAll();
    onToast('API key generated. Copy the secret now — it will not be shown again.');
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    setSubmittingTicket(true);
    try {
      await createSupportTicket(profile.uid, {
        subject: ticketSubject.trim(),
        category: ticketCategory,
        priority: ticketPriority,
        message: ticketMessage.trim(),
      });
      setTicketSubject('');
      setTicketMessage('');
      await onRefreshAll();
      onToast('Priority support ticket submitted.');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleToggleNotifications = async () => {
    const perm = await onRequestPushPermission();
    const enabled = perm === 'granted';
    await updateUserPreferences(profile.uid, { notificationsEnabled: enabled });
    onProfileUpdate({ notificationsEnabled: enabled });
    onToast(enabled ? 'Push notifications enabled.' : 'Notification permission declined in browser.');
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-6">
      <div className="pb-5 border-b border-slate-200 dark:border-slate-800">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Security &amp; Enterprise Admin
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Zero-knowledge keys, smart filtering, custom domains, RBAC, SSO, backups, compliance, developer API, and 24/7 support
        </p>
      </div>

      {/* Interactive Tab Bar */}
      <div className="mt-5 flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6 max-w-5xl space-y-6">
        {/* ---------------- TAB 1: VAULT, FILTERS, PUSH & IMAP BRIDGE ---------------- */}
        {activeTab === 'vault' && (
          <>
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Zero-Knowledge Key Vault
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Algorithm: RSA-OAEP 2048-bit + AES-GCM 256-bit · Device private key: {hasLocalPrivateKey ? 'Present locally' : 'Missing on this device'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportRecovery}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Recovery</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRotateKeys()}
                    disabled={rotating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                    <span>Rotate Keys</span>
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">SHA-256 Public Key Fingerprint</p>
                  <p className="mt-1 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                    {profile.keyFingerprint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('fp', profile.keyFingerprint)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  {copiedId === 'fp' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'fp' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </section>

            {/* Push Notifications & Third-Party Email Clients */}
            <section className="grid md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Push Notifications
                  </h3>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Receive instant browser alerts when encrypted mail arrives in your inbox. Current permission:{' '}
                  <span className="font-mono text-slate-900 dark:text-slate-200">{pushPermission}</span>.
                </p>
                <button
                  type="button"
                  onClick={() => void handleToggleNotifications()}
                  className="mt-4 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {pushPermission === 'granted' ? 'Notifications Active' : 'Enable Push Notifications'}
                </button>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Third-Party Clients (IMAP / SMTP Bridge)
                  </h3>
                </div>
                <div className="mt-3 space-y-1.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                  <p>IMAP: 127.0.0.1:1143 (STARTTLS)</p>
                  <p>SMTP: 127.0.0.1:1025 (STARTTLS)</p>
                  <p>User: {profile.address}</p>
                </div>
                <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Compatible with Thunderbird, Apple Mail, and Outlook. You can also export any message as <span className="font-mono">.eml</span> directly from the reading pane.
                </p>
              </div>
            </section>

            {/* Smart Filtering Rules */}
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#0F4C81] dark:text-sky-400" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Smart Filtering Rules
                </h2>
              </div>
              <form onSubmit={(e) => void handleAddFilter(e)} className="mt-4 grid sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  required
                  value={newFilterName}
                  onChange={(e) => setNewFilterName(e.target.value)}
                  placeholder="Rule name"
                  className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={newFilterField}
                  onChange={(e) => setNewFilterField(e.target.value as SmartFilter['matchField'])}
                  className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="from">Sender</option>
                  <option value="subject">Subject</option>
                  <option value="body">Body</option>
                </select>
                <input
                  type="text"
                  required
                  value={newFilterValue}
                  onChange={(e) => setNewFilterValue(e.target.value)}
                  placeholder="Contains text…"
                  className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={newFilterAction}
                  onChange={(e) => setNewFilterAction(e.target.value as SmartFilter['action'])}
                  className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="label">Apply label</option>
                  <option value="star">Star</option>
                  <option value="archive">Archive</option>
                  <option value="markRead">Mark read</option>
                </select>
                {newFilterAction === 'label' ? (
                  <select
                    value={newFilterLabel}
                    onChange={(e) => setNewFilterLabel(e.target.value)}
                    className="sm:col-span-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {SYSTEM_LABELS.map((lbl) => (
                      <option key={lbl} value={lbl}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="hidden sm:block sm:col-span-1" />
                )}
                <button
                  type="submit"
                  className="sm:col-span-1 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold py-2 hover:opacity-95"
                >
                  Add
                </button>
              </form>

              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {filters.length === 0 ? (
                  <p className="py-4 text-xs text-slate-500 dark:text-slate-400">No smart filters configured yet.</p>
                ) : (
                  filters.map((f) => (
                    <div key={f.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{f.name}</p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                          If <span className="font-mono">{f.matchField}</span> contains &ldquo;{f.matchValue}&rdquo; →{' '}
                          {f.action === 'label' ? `label ${f.targetLabel}` : f.action}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await toggleSmartFilter(profile.uid, f.id, !f.enabled);
                            await onRefreshAll();
                          }}
                          className="text-xs font-medium text-[#0F4C81] dark:text-sky-400 hover:underline"
                        >
                          {f.enabled ? 'Enabled' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeSmartFilter(profile.uid, f.id);
                            await onRefreshAll();
                          }}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </>
        )}

        {/* ---------------- TAB 2: CUSTOM DOMAINS ---------------- */}
        {activeTab === 'domains' && (
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Custom Enterprise Domains
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Connect your organization&apos;s domain with DKIM, SPF, DMARC, and MX routing records.
            </p>
            <form onSubmit={(e) => void handleAddDomain(e)} className="mt-4 flex gap-2.5 max-w-md">
              <input
                type="text"
                required
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="company.org"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={addingDomain}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Domain</span>
              </button>
            </form>

            <div className="mt-6 space-y-4">
              {domains.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                  No custom domains added yet. Default personal mailbox: <span className="font-mono">{profile.address}</span>
                </p>
              ) : (
                domains.map((d) => (
                  <div key={d.id} className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">{d.domainName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Status: {d.status === 'verified' ? 'Verified' : 'Pending DNS propagation'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {d.status === 'pending' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await markDomainVerified(profile.uid, d.id);
                              await onRefreshAll();
                              onToast(`${d.domainName} marked as verified.`);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-medium"
                          >
                            Verify DNS
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await removeCustomDomain(profile.uid, d.id);
                            await onRefreshAll();
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono">
                      {[
                        { label: 'TXT Verify', val: d.verificationToken },
                        { label: 'MX', val: d.mxRecord },
                        { label: 'SPF', val: d.spfRecord },
                        { label: 'DKIM', val: `${d.dkimSelector}._domainkey.${d.domainName}` },
                        { label: 'DMARC', val: d.dmarcRecord },
                      ].map((rec) => (
                        <div key={rec.label} className="py-2 flex items-center justify-between gap-3">
                          <span className="text-slate-500 dark:text-slate-400 w-20 shrink-0">{rec.label}</span>
                          <span className="flex-1 truncate text-slate-800 dark:text-slate-200">{rec.val}</span>
                          <button
                            type="button"
                            onClick={() => copyText(`${d.id}-${rec.label}`, rec.val)}
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {copiedId === `${d.id}-${rec.label}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* ---------------- TAB 3: RBAC & SSO ---------------- */}
        {activeTab === 'rbac' && (
          <div className="space-y-6">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Role-Based Access Control (RBAC)
              </h2>
              <form onSubmit={(e) => void handleAddMember(e)} className="mt-4 grid sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="Full name"
                  className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="email"
                  required
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="user@company.org"
                  className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value as TeamMember['role'])}
                  className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="Owner">Owner</option>
                  <option value="Admin">Admin</option>
                  <option value="Security Auditor">Security Auditor</option>
                  <option value="Member">Member</option>
                  <option value="Guest">Guest</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold py-2"
                >
                  Invite
                </button>
              </form>

              <div className="mt-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pr-4">Member</th>
                      <th className="py-2.5 px-4">Email</th>
                      <th className="py-2.5 px-4">Role</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 pl-4 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    <tr>
                      <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">{profile.displayName} (You)</td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">{profile.address}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">Owner</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">active</td>
                      <td className="py-3 pl-4 text-right text-slate-400">—</td>
                    </tr>
                    {teamMembers.map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">{m.name}</td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">{m.email}</td>
                        <td className="py-3 px-4">
                          <select
                            value={m.role}
                            onChange={async (e) => {
                              await updateTeamMemberRole(profile.uid, m.id, e.target.value as TeamMember['role']);
                              await onRefreshAll();
                            }}
                            className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                          >
                            <option value="Owner">Owner</option>
                            <option value="Admin">Admin</option>
                            <option value="Security Auditor">Security Auditor</option>
                            <option value="Member">Member</option>
                            <option value="Guest">Guest</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{m.status}</td>
                        <td className="py-3 pl-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await removeTeamMember(profile.uid, m.id);
                              await onRefreshAll();
                            }}
                            className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* SSO Integration */}
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Single Sign-On (SSO) Integration
              </h2>
              <form onSubmit={(e) => void handleSaveSso(e)} className="mt-4 space-y-4 max-w-xl">
                <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ssoEnabled}
                    onChange={(e) => setSsoEnabled(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                  <span>Enforce SSO authentication for custom domain members</span>
                </label>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Provider</label>
                    <select
                      value={ssoProvider}
                      onChange={(e) => setSsoProvider(e.target.value as UserProfile['ssoProvider'])}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="SAML 2.0">SAML 2.0</option>
                      <option value="OIDC">OIDC</option>
                      <option value="Okta">Okta</option>
                      <option value="Microsoft Entra">Microsoft Entra</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">IdP Entity ID</label>
                    <input
                      type="text"
                      value={ssoEntityId}
                      onChange={(e) => setSsoEntityId(e.target.value)}
                      placeholder="urn:example:idp"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Metadata XML / Discovery URL
                  </label>
                  <input
                    type="url"
                    value={ssoMetadataUrl}
                    onChange={(e) => setSsoMetadataUrl(e.target.value)}
                    placeholder="https://idp.company.org/.well-known/openid-configuration"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95"
                >
                  Save SSO Configuration
                </button>
              </form>
            </section>
          </div>
        )}

        {/* ---------------- TAB 4: AUTOMATED BACKUPS ---------------- */}
        {activeTab === 'backups' && (
          <section className="space-y-6">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 grid md:grid-cols-2 gap-8">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Automated Backup Policy
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Configure encrypted cloud backup cadence for your mailbox, contacts, and calendar.
                </p>
                <div className="mt-4 space-y-3">
                  <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={backupEnabled}
                      onChange={(e) => setBackupEnabled(e.target.checked)}
                    />
                    <span>Enable automated backups</span>
                  </label>
                  <select
                    value={backupFreq}
                    onChange={(e) => setBackupFreq(e.target.value as UserProfile['backupFrequency'])}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="daily">Daily (02:00 UTC)</option>
                    <option value="weekly">Weekly (Sunday 02:00 UTC)</option>
                    <option value="manual">Manual only</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleSaveBackupPolicy()}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Save Policy
                  </button>
                </div>
              </div>

              <form onSubmit={(e) => void handleRunEncryptedBackup(e)} className="space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Export Encrypted Vault Now
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Protected locally with PBKDF2-SHA256 (100k iterations) + AES-GCM-256 before download.
                </p>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  placeholder="Backup passphrase (min 8 chars)"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={runningBackup}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{runningBackup ? 'Encrypting…' : 'Create & Download Snapshot'}</span>
                </button>
              </form>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
                Snapshot History
              </h3>
              {backups.length === 0 ? (
                <p className="py-4 text-xs text-slate-500 dark:text-slate-400">No encrypted snapshots recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {backups.map((b) => (
                    <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">{b.label}</p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {b.encryptionScheme} · SHA256 {b.checksum.slice(0, 14)}…
                        </p>
                      </div>
                      <p className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {b.itemCount} items · {formatBytes(b.sizeBytes)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ---------------- TAB 5: COMPLIANCE, AUDITS & SELF-HOST ---------------- */}
        {activeTab === 'compliance' && (
          <div className="space-y-6">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Compliance Certifications &amp; Third-Party Audits
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerFileDownload(
                      'interact-mail-compliance-report.json',
                      JSON.stringify(
                        {
                          product: 'Interact Mail',
                          generatedAt: new Date().toISOString(),
                          frameworks: ['GDPR', 'HIPAA Security Rule', 'SOC 2 Type II Readiness'],
                          encryption: 'RSA-OAEP-2048 + AES-GCM-256 + TLS 1.3',
                          publicSourceAudit: 'Available via reproducible container digests',
                        },
                        null,
                        2
                      ),
                      'application/json'
                    );
                    onToast('Compliance readiness summary downloaded.');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] dark:text-sky-400 hover:underline"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Summary</span>
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {[
                  { title: 'GDPR Data Sovereignty', note: 'Data export, zero ad profiling, right to deletion', state: 'Compliant' },
                  { title: 'HIPAA Security Readiness', note: 'Encrypted message payloads, RBAC, audit logs, BAA support', state: 'Ready' },
                  { title: 'SOC 2 Type II Readiness', note: 'Access governance, key rotation policies, continuous logging', state: 'In Progress' },
                  { title: 'Independent Cryptographic Review', note: 'Nordic Security Labs · Q4 review · Zero critical findings', state: 'Published' },
                ].map((item) => (
                  <div key={item.title} className="px-6 py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{item.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.note}</p>
                    </div>
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300 shrink-0">{item.state}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
                <span className="font-mono text-xs text-slate-400">Self-Hosting · docker-compose.yml (Open Source)</span>
                <button
                  type="button"
                  onClick={() => copyText('docker', DOCKER_SNIPPET)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white"
                >
                  {copiedId === 'docker' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'docker' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="p-5 font-mono text-xs leading-relaxed overflow-x-auto text-slate-200">
                <code>{DOCKER_SNIPPET}</code>
              </pre>
            </section>
          </div>
        )}

        {/* ---------------- TAB 6: DEVELOPER API DOCS & KEYS ---------------- */}
        {activeTab === 'api' && (
          <div className="space-y-6">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                API Key Registry
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Keys are SHA-256 hashed before storage. Raw secrets are shown only once at creation.
              </p>

              <form onSubmit={(e) => void handleCreateApiKey(e)} className="mt-4 flex flex-wrap gap-2.5">
                <input
                  type="text"
                  required
                  value={apiKeyName}
                  onChange={(e) => setApiKeyName(e.target.value)}
                  placeholder="Key label (e.g. CI Alerts)"
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={apiKeyScope}
                  onChange={(e) => setApiKeyScope(e.target.value as ApiKeyRecord['scope'])}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="mail:send">mail:send</option>
                  <option value="mail:read">mail:read</option>
                  <option value="admin:full">admin:full</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold"
                >
                  Generate Key
                </button>
              </form>

              {revealedSecret && (
                <div className="mt-4 p-3.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Copy this secret now (shown once)
                    </p>
                    <p className="font-mono text-xs text-amber-800 dark:text-amber-100 truncate mt-0.5">{revealedSecret}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('secret', revealedSecret)}
                    className="px-2.5 py-1.5 rounded bg-amber-900 text-white text-xs font-medium shrink-0"
                  >
                    {copiedId === 'secret' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {apiKeys.length === 0 ? (
                  <p className="py-4 text-slate-500 dark:text-slate-400">No API keys created yet.</p>
                ) : (
                  apiKeys.map((k) => (
                    <div key={k.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {k.name} · <span className="font-mono text-slate-500">{k.scope}</span>
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {k.keyPrefix}•••••• · {k.status}
                        </p>
                      </div>
                      {k.status === 'active' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await revokeApiKeyRecord(profile.uid, k.id);
                            await onRefreshAll();
                            onToast('API key revoked permanently.');
                          }}
                          className="text-xs text-red-700 dark:text-red-400 hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono text-slate-300">POST /v1/messages</span>
                  <div className="flex gap-1 bg-slate-800 p-0.5 rounded">
                    <button
                      type="button"
                      onClick={() => setCodeLang('curl')}
                      className={`px-2 py-0.5 rounded ${codeLang === 'curl' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
                    >
                      cURL
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeLang('ts')}
                      className={`px-2 py-0.5 rounded ${codeLang === 'ts' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
                    >
                      TypeScript
                    </button>
                  </div>
                </div>
              </div>
              <pre className="p-5 font-mono text-xs leading-relaxed overflow-x-auto text-slate-200">
                <code>
                  {codeLang === 'curl'
                    ? `curl -X POST https://api.interact.mail/v1/messages \\
  -H "Authorization: Bearer $INTERACT_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "${profile.address}",
    "to": ["security@interact.mail"],
    "subject": "Automated audit check",
    "encrypt": true,
    "body": "Ciphertext verified."
  }'`
                    : `const res = await fetch('https://api.interact.mail/v1/messages', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.INTERACT_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    from: '${profile.address}',
    to: ['security@interact.mail'],
    subject: 'Automated audit check',
    encrypt: true,
    body: 'Ciphertext verified.',
  }),
});`}
                </code>
              </pre>
            </section>
          </div>
        )}

        {/* ---------------- TAB 7: 24/7 PRIORITY SUPPORT ---------------- */}
        {activeTab === 'support' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                {!supportImgFailed ? (
                  <img
                    src="/src/assets/images/avatar_support_lead_1798618900417.jpg"
                    alt="Marcus Chen, Principal Support Engineer"
                    referrerPolicy="no-referrer"
                    onError={() => setSupportImgFailed(true)}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#0F4C81] text-white flex items-center justify-center font-semibold">
                    MC
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Marcus Chen</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">24/7 Priority Response Lead</p>
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Urgent encryption, DNS, and SSO incidents receive round-the-clock engineering escalation.
              </p>

              <form onSubmit={(e) => void handleSubmitTicket(e)} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <input
                  type="text"
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Issue summary"
                  maxLength={160}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={ticketCategory}
                    onChange={(e) => setTicketCategory(e.target.value as SupportTicket['category'])}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="Encryption">Encryption</option>
                    <option value="Domains">Domains</option>
                    <option value="SSO & RBAC">SSO &amp; RBAC</option>
                    <option value="API">API</option>
                    <option value="Billing">Billing</option>
                    <option value="General">General</option>
                  </select>
                  <select
                    value={ticketPriority}
                    onChange={(e) => setTicketPriority(e.target.value as SupportTicket['priority'])}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="Urgent">Urgent</option>
                    <option value="High">High</option>
                    <option value="Normal">Normal</option>
                  </select>
                </div>
                <textarea
                  required
                  rows={4}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe the issue and affected domain or message ID…"
                  maxLength={2000}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="w-full py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  {submittingTicket ? 'Submitting…' : 'Open Support Ticket'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
                Your Support Requests
              </h2>
              {tickets.length === 0 ? (
                <p className="py-6 text-xs text-slate-500 dark:text-slate-400">No open tickets. Need help? Submit a request on the left.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tickets.map((t) => (
                    <div key={t.id} className="py-4 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.subject}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {t.category} · {t.priority} priority · {t.status}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{t.message}</p>
                      </div>
                      {t.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await resolveSupportTicket(profile.uid, t.id);
                            await onRefreshAll();
                            onToast('Ticket marked resolved.');
                          }}
                          className="text-xs font-medium text-[#0F4C81] dark:text-sky-400 hover:underline shrink-0"
                        >
                          Mark Resolved
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
