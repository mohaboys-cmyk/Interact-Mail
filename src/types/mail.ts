import { Timestamp } from 'firebase/firestore';

export type FolderId = 'inbox' | 'sent' | 'drafts' | 'archive' | 'spam' | 'trash';
export type MailFilterTab = 'all' | 'unread' | 'encrypted' | 'attachments';
export type AppSection = 'mail' | 'calendar' | 'contacts' | 'security' | 'admin';
export type SecurityTab = 'vault' | 'domains' | 'rbac' | 'backups' | 'compliance' | 'api' | 'support';

export interface AttachmentItem {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

export interface DirectoryEntry {
  uid: string;
  handle: string;
  address: string;
  displayName: string;
  publicKeySpki: string;
  keyFingerprint: string;
  updatedAt?: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  handle: string;
  address: string;
  publicKeySpki: string;
  keyFingerprint: string;
  backupEnabled: boolean;
  backupFrequency: 'daily' | 'weekly' | 'manual';
  notificationsEnabled: boolean;
  theme: 'light' | 'dark';
  ssoEnabled: boolean;
  ssoEntityId: string;
  ssoMetadataUrl: string;
  ssoProvider: 'SAML 2.0' | 'OIDC' | 'Okta' | 'Microsoft Entra';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MailMessage {
  id: string;
  ownerId: string;
  threadId: string;
  senderUid: string;
  senderName: string;
  senderAddress: string;
  recipientAddress: string;
  ccAddress: string;
  subject: string;
  snippet: string;
  body: string;
  isEncrypted: boolean;
  encryptionAlgo: 'RSA-OAEP-AES-GCM-256' | 'TLS';
  encryptedKey: string;
  iv: string;
  folder: FolderId;
  isRead: boolean;
  isStarred: boolean;
  labels: string[];
  attachments: AttachmentItem[];
  hasAttachments: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DecryptedMailMessage extends MailMessage {
  decryptedBody: string;
  decryptionStatus: 'verified' | 'tls' | 'locked';
}

export interface Contact {
  id: string;
  ownerId: string;
  name: string;
  email: string;
  company: string;
  role: string;
  phone: string;
  group: 'Personal' | 'Work' | 'Security' | 'Enterprise';
  notes: string;
  keyFingerprint: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CalendarEvent {
  id: string;
  ownerId: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  location: string;
  attendees: string[];
  description: string;
  color: 'cobalt' | 'emerald' | 'amber' | 'slate';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SmartFilter {
  id: string;
  ownerId: string;
  name: string;
  matchField: 'from' | 'subject' | 'body';
  matchValue: string;
  action: 'label' | 'star' | 'archive' | 'markRead';
  targetLabel: string;
  enabled: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CustomDomain {
  id: string;
  ownerId: string;
  domainName: string;
  verificationToken: string;
  status: 'pending' | 'verified';
  dkimSelector: string;
  mxRecord: string;
  spfRecord: string;
  dmarcRecord: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TeamMember {
  id: string;
  ownerId: string;
  name: string;
  email: string;
  role: 'Owner' | 'Admin' | 'Security Auditor' | 'Member' | 'Guest';
  status: 'active' | 'invited';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ApiKeyRecord {
  id: string;
  ownerId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scope: 'mail:send' | 'mail:read' | 'admin:full';
  status: 'active' | 'revoked';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BackupRecord {
  id: string;
  ownerId: string;
  label: string;
  itemCount: number;
  sizeBytes: number;
  encryptionScheme: string;
  checksum: string;
  status: 'completed';
  createdAt?: Timestamp | null;
}

export interface SupportTicket {
  id: string;
  ownerId: string;
  subject: string;
  category: 'Encryption' | 'Domains' | 'SSO & RBAC' | 'API' | 'Billing' | 'General';
  priority: 'Urgent' | 'High' | 'Normal';
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AppConfig {
  registrationOpen: boolean;
  maintenanceMode: boolean;
  announcement: string;
  defaultStarterMail: boolean;
  updatedAt?: Timestamp | null;
}

export interface AdminStats {
  totalAccounts: number;
  totalMessages: number;
  totalEncrypted: number;
  updatedAt?: Timestamp | null;
}

export const SYSTEM_LABELS = ['Work', 'Personal', 'Security', 'Invoices', 'Newsletters'] as const;
