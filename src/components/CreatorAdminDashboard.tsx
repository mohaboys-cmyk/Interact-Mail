import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Lock,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  CREATOR_ADMIN_EMAIL,
  CreatorDashboardData,
  deleteDirectoryAccount,
  fetchCreatorDashboardData,
  saveAppConfig,
  syncAdminStatsRecord,
} from '../lib/adminService';
import { triggerFileDownload } from '../lib/crypto';
import { AppConfig, DirectoryEntry, UserProfile } from '../types/mail';

interface CreatorAdminDashboardProps {
  appConfig: AppConfig;
  onAppConfigSaved: (next: AppConfig) => void;
  onToast: (msg: string) => void;
}

function getLast7Days(): { key: string; label: string }[] {
  const days: { key: string; label: string }[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = d.toLocaleDateString([], { weekday: 'short' });
    days.push({ key, label });
  }
  return days;
}

export const CreatorAdminDashboard: React.FC<CreatorAdminDashboardProps> = ({
  appConfig,
  onAppConfigSaved,
  onToast,
}) => {
  const [data, setData] = useState<CreatorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [confirmDeleteHandle, setConfirmDeleteHandle] = useState<string | null>(null);

  // Live App Config Form
  const [registrationOpen, setRegistrationOpen] = useState(appConfig.registrationOpen);
  const [maintenanceMode, setMaintenanceMode] = useState(appConfig.maintenanceMode);
  const [defaultStarterMail, setDefaultStarterMail] = useState(appConfig.defaultStarterMail);
  const [announcement, setAnnouncement] = useState(appConfig.announcement);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    setRegistrationOpen(appConfig.registrationOpen);
    setMaintenanceMode(appConfig.maintenanceMode);
    setDefaultStarterMail(appConfig.defaultStarterMail);
    setAnnouncement(appConfig.announcement);
  }, [appConfig]);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const result = await fetchCreatorDashboardData();
      setData(result);
      void syncAdminStatsRecord(result.totalAccounts, result.totalMessages, result.totalEncrypted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load creator dashboard metrics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Merge directory entries with user profiles for a complete accounts table
  const combinedAccounts = useMemo(() => {
    if (!data) return [];
    const userByUid = new Map<string, UserProfile>();
    data.users.forEach((u) => userByUid.set(u.uid, u));

    const rows = data.directoryEntries.map((entry: DirectoryEntry) => {
      const profile = userByUid.get(entry.uid);
      return {
        uid: entry.uid,
        handle: entry.handle,
        address: entry.address,
        displayName: profile?.displayName || entry.displayName,
        authEmail: profile?.email || '—',
        keyFingerprint: entry.keyFingerprint,
        ssoEnabled: Boolean(profile?.ssoEnabled),
        backupEnabled: Boolean(profile?.backupEnabled),
        createdAt: profile?.createdAt ? profile.createdAt.toDate() : null,
        updatedAt: entry.updatedAt ? entry.updatedAt.toDate() : null,
      };
    });

    rows.sort((a, b) => {
      const ta = a.createdAt?.getTime() || a.updatedAt?.getTime() || 0;
      const tb = b.createdAt?.getTime() || b.updatedAt?.getTime() || 0;
      return tb - ta;
    });

    return rows;
  }, [data]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return combinedAccounts;
    return combinedAccounts.filter(
      (a) =>
        a.address.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q) ||
        a.authEmail.toLowerCase().includes(q)
    );
  }, [combinedAccounts, search]);

  // Real 7-day account creation chart data
  const chartData = useMemo(() => {
    const days = getLast7Days();
    const counts = new Map<string, number>();
    days.forEach((d) => counts.set(d.key, 0));

    combinedAccounts.forEach((a) => {
      const dt = a.createdAt || a.updatedAt;
      if (!dt) return;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      if (counts.has(key)) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });

    const items = days.map((d) => ({ ...d, count: counts.get(d.key) || 0 }));
    const max = Math.max(1, ...items.map((i) => i.count));
    return { items, max };
  }, [combinedAccounts]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const next = {
        registrationOpen,
        maintenanceMode,
        announcement: announcement.trim(),
        defaultStarterMail,
      };
      await saveAppConfig(next);
      onAppConfigSaved({ ...next, updatedAt: appConfig.updatedAt });
      onToast('App configuration updated live for all users.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save app settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRemoveDirectory = async (handle: string) => {
    try {
      await deleteDirectoryAccount(handle);
      setConfirmDeleteHandle(null);
      onToast(`Removed ${handle}@interact.mail from directory.`);
      await loadData(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove directory entry.');
    }
  };

  const handleExportCsv = () => {
    const header = ['Address', 'Display Name', 'Auth Email', 'Created At', 'SSO Enabled', 'Key Fingerprint'];
    const rows = combinedAccounts.map((a) => [
      a.address,
      `"${a.displayName.replace(/"/g, '""')}"`,
      a.authEmail,
      a.createdAt ? a.createdAt.toISOString() : '',
      a.ssoEnabled ? 'Yes' : 'No',
      a.keyFingerprint,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    triggerFileDownload(
      `interact-mail-accounts-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv'
    );
    onToast('Exported accounts CSV.');
  };

  const encryptedPct =
    data && data.totalMessages > 0
      ? Math.round((data.totalEncrypted / data.totalMessages) * 100)
      : 0;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-6 pb-24 bg-[#F6F8FC] dark:bg-[#0D1016]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Creator Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Restricted to <span className="font-mono">{CREATOR_ADMIN_EMAIL}</span> · Live platform accounts and settings
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || combinedAccounts.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-5 p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Email Accounts Created</span>
            <Users className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {loading ? '—' : data?.totalAccounts ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Active @interact.mail handles</p>
        </div>

        <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">User Profiles</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {loading ? '—' : data?.totalUsers ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Registered user records</p>
        </div>

        <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Total Emails Created</span>
            <Mail className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {loading ? '—' : data?.totalMessages ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Across all mailboxes (sent &amp; received)</p>
        </div>

        <div className="bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Encrypted Messages</span>
            <Lock className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {loading ? '—' : data?.totalEncrypted ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {encryptedPct}% of total mail volume
          </p>
        </div>
      </div>

      {/* Growth Chart + App Management Controls */}
      <div className="mt-6 grid lg:grid-cols-12 gap-6 items-start">
        {/* Last 7 Days Accounts Created SVG Bar Chart */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                New Accounts (Last 7 Days)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Daily @interact.mail registrations
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {chartData.items.reduce((acc, i) => acc + i.count, 0)} total
            </span>
          </div>

          <div className="mt-6 flex items-end justify-between gap-3 h-44 pt-4">
            {chartData.items.map((bar) => {
              const heightPct = Math.max(bar.count > 0 ? 12 : 3, Math.round((bar.count / chartData.max) * 100));
              return (
                <div key={bar.key} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    {bar.count}
                  </span>
                  <div className="w-full max-w-[44px] flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        bar.count > 0
                          ? 'bg-[#0B57D0] dark:bg-sky-500'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{bar.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live App Management Form */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
            App Controls
          </h2>

          <form onSubmit={(e) => void handleSaveConfig(e)} className="mt-4 space-y-4">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Allow New Registrations</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Permit visitors to claim new @interact.mail handles
                </p>
              </div>
              <input
                type="checkbox"
                checked={registrationOpen}
                onChange={(e) => setRegistrationOpen(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0B57D0]"
              />
            </label>

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Maintenance Notice</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Display a maintenance banner across the app
                </p>
              </div>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0B57D0]"
              />
            </label>

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Pre-check Welcome Mail</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Default sample emails checked during signup
                </p>
              </div>
              <input
                type="checkbox"
                checked={defaultStarterMail}
                onChange={(e) => setDefaultStarterMail(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0B57D0]"
              />
            </label>

            <div>
              <label htmlFor="admin-announcement" className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Global Announcement Banner
              </label>
              <input
                id="admin-announcement"
                type="text"
                maxLength={280}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Optional notice visible to all signed-in users"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="w-full py-2.5 rounded-full bg-[#0B57D0] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
            >
              {savingConfig ? 'Saving…' : 'Save App Settings'}
            </button>
          </form>
        </section>
      </div>

      {/* All Created Email Accounts Directory Table */}
      <section className="mt-6 bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              All Registered Email Accounts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Showing {filteredAccounts.length} of {combinedAccounts.length} accounts (message contents remain private)
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search accounts…"
              className="w-full pl-9 pr-3 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading registered accounts…
            </div>
          ) : filteredAccounts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching email accounts found.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-3 px-5">Interact Address</th>
                  <th className="py-3 px-4">Display Name</th>
                  <th className="py-3 px-4 hidden md:table-cell">Sign-in Email</th>
                  <th className="py-3 px-4 hidden lg:table-cell">Created</th>
                  <th className="py-3 px-4 hidden xl:table-cell">Key Fingerprint</th>
                  <th className="py-3 px-5 text-right">Directory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredAccounts.map((acc) => {
                  const isSelf = acc.authEmail.toLowerCase() === CREATOR_ADMIN_EMAIL;
                  return (
                    <tr key={acc.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
                      <td className="py-3 px-5 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {acc.address}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {acc.displayName}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 hidden md:table-cell">
                        {acc.authEmail}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 hidden lg:table-cell whitespace-nowrap">
                        {acc.createdAt ? acc.createdAt.toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 hidden xl:table-cell">
                        {acc.keyFingerprint.slice(0, 14)}…
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400">Creator</span>
                        ) : confirmDeleteHandle === acc.handle ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleRemoveDirectory(acc.handle)}
                              className="text-red-700 dark:text-red-400 font-semibold hover:underline"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteHandle(null)}
                              className="text-slate-500 hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteHandle(acc.handle)}
                            title="Remove handle from directory"
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
