import React, { useMemo, useState } from 'react';
import { Calendar, KeyRound, Mail, Plus, Search, Trash2, X } from 'lucide-react';
import { removeContact, saveContact } from '../lib/dataService';
import { Contact, UserProfile } from '../types/mail';

interface ContactsViewProps {
  profile: UserProfile;
  contacts: Contact[];
  onComposeTo: (email: string) => void;
  onScheduleWith: (title: string) => void;
  onRefresh: () => Promise<void>;
}

const GROUPS = ['All', 'Personal', 'Work', 'Security', 'Enterprise'] as const;

export const ContactsView: React.FC<ContactsViewProps> = ({
  profile,
  contacts,
  onComposeTo,
  onScheduleWith,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<(typeof GROUPS)[number]>('All');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [group, setGroup] = useState<Contact['group']>('Work');
  const [notes, setNotes] = useState('');
  const [keyFingerprint, setKeyFingerprint] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (groupFilter !== 'All' && c.group !== groupFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q)
      );
    });
  }, [contacts, search, groupFilter]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setEmail('');
    setCompany('');
    setRole('');
    setPhone('');
    setGroup('Work');
    setNotes('');
    setKeyFingerprint('');
    setShowModal(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setName(c.name);
    setEmail(c.email);
    setCompany(c.company);
    setRole(c.role);
    setPhone(c.phone);
    setGroup(c.group);
    setNotes(c.notes);
    setKeyFingerprint(c.keyFingerprint);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setSaving(true);
    try {
      await saveContact(
        profile.uid,
        {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          company: company.trim(),
          role: role.trim(),
          phone: phone.trim(),
          group,
          notes: notes.trim(),
          keyFingerprint: keyFingerprint.trim(),
        },
        editing?.id
      );
      setShowModal(false);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (contactId: string) => {
    await removeContact(profile.uid, contactId);
    setShowModal(false);
    await onRefresh();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Contacts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {contacts.length} saved address book entries with optional verified E2EE fingerprints
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Contact</span>
        </button>
      </div>

      {/* Filter & Search bar */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                groupFilter === g
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contacts…"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Contact Table */}
      <div className="mt-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No contacts found</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Add a colleague or security contact to enable quick autocomplete and key verification.
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4 hidden md:table-cell">Organization</th>
                <th className="py-3 px-4 hidden lg:table-cell">Group</th>
                <th className="py-3 px-4 hidden xl:table-cell">Key Fingerprint</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      className="text-left font-medium text-slate-900 dark:text-slate-100 hover:underline"
                    >
                      {c.name}
                    </button>
                    {c.role && <p className="text-xs text-slate-500 dark:text-slate-400">{c.role}</p>}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {c.email}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 hidden md:table-cell">
                    {c.company || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 hidden lg:table-cell">
                    {c.group}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 hidden xl:table-cell">
                    {c.keyFingerprint ? (
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        {c.keyFingerprint.slice(0, 14)}…
                      </span>
                    ) : (
                      'Not pinned'
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onComposeTo(c.email)}
                      title={`Email ${c.name}`}
                      className="inline-flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F4C81] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Mail className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onScheduleWith(`Meeting with ${c.name}`)}
                      title={`Schedule meeting with ${c.name}`}
                      className="inline-flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-[#0F4C81] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 ml-1"
                    >
                      <Calendar className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Contact Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editing ? 'Edit Contact' : 'New Contact'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="mt-4 space-y-3">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                maxLength={100}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@interact.mail"
                maxLength={160}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company"
                  maxLength={100}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Role"
                  maxLength={100}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone"
                  maxLength={40}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
                <select
                  value={group}
                  onChange={(e) => setGroup(e.target.value as Contact['group'])}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Personal">Personal</option>
                  <option value="Work">Work</option>
                  <option value="Security">Security</option>
                  <option value="Enterprise">Enterprise</option>
                </select>
              </div>
              <input
                type="text"
                value={keyFingerprint}
                onChange={(e) => setKeyFingerprint(e.target.value)}
                placeholder="Pinned SHA-256 key fingerprint (optional)"
                maxLength={120}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes"
                rows={2}
                maxLength={500}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <div className="pt-2 flex items-center justify-between gap-2">
                {editing ? (
                  <button
                    type="button"
                    onClick={() => void handleDelete(editing.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-red-700 dark:text-red-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save Contact'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
