// Synchronized verbatim with firebase-blueprint.json & firestore.rules

export const VALIDATION_LIMITS = {
  idMax: 128,
  handleMin: 3,
  handleMax: 40,
  displayNameMax: 80,
  emailMax: 160,
  addressMax: 80,
  ccMax: 320,
  subjectMax: 240,
  snippetMax: 280,
  bodyMax: 120000,
  labelsMaxCount: 6,
  labelMaxLen: 40,
  attachmentsMaxCount: 5,
  attachmentMaxBytes: 350000,
  attachmentNameMax: 120,
  attachmentTypeMax: 80,
  attachmentDataUrlMax: 480000,
  attendeesMaxCount: 10,
  eventTitleMax: 140,
  eventLocationMax: 180,
  eventDescriptionMax: 800,
  contactNameMax: 100,
  contactCompanyMax: 100,
  contactRoleMax: 100,
  contactPhoneMax: 40,
  contactNotesMax: 500,
  filterNameMax: 80,
  filterValueMax: 120,
  domainNameMax: 120,
  ssoEntityIdMax: 240,
  ssoMetadataUrlMax: 300,
  ticketSubjectMax: 160,
  ticketMessageMax: 2000,
  publicKeySpkiMax: 2048,
  keyFingerprintMax: 120,
} as const;

export const HANDLE_PATTERN = /^[a-z0-9][a-z0-9._-]{1,38}[a-z0-9]$/;
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_PATTERN = /^\d{2}:\d{2}$/;

export function clampStr(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function normalizeHandle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/@interact\.mail$/i, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function isValidInteractHandle(input: string): boolean {
  const handle = normalizeHandle(input);
  return handle.length >= VALIDATION_LIMITS.handleMin && handle.length <= VALIDATION_LIMITS.handleMax && HANDLE_PATTERN.test(handle);
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`.slice(0, 64);
}

export function extractInteractHandleFromAddress(address: string): string | null {
  const lower = address.trim().toLowerCase();
  if (!lower.endsWith('@interact.mail')) return null;
  const candidate = lower.slice(0, -'@interact.mail'.length);
  return isValidInteractHandle(candidate) ? candidate : null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeDate(date: Date): string {
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7 && diffDays >= 0) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= VALIDATION_LIMITS.emailMax && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
