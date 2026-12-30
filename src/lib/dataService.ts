import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  encryptHybridMessage,
  generateIdentityKeyPair,
  loadPrivateKeyLocally,
  savePrivateKeyLocally,
} from './crypto';
import {
  clampStr,
  extractInteractHandleFromAddress,
  generateSafeId,
  normalizeHandle,
  VALIDATION_LIMITS,
} from './validation';
import {
  ApiKeyRecord,
  AttachmentItem,
  BackupRecord,
  CalendarEvent,
  Contact,
  CustomDomain,
  DirectoryEntry,
  FolderId,
  MailMessage,
  SmartFilter,
  SupportTicket,
  TeamMember,
  UserProfile,
} from '../types/mail';

export async function lookupDirectoryHandle(handleOrAddress: string): Promise<DirectoryEntry | null> {
  const handle = normalizeHandle(handleOrAddress);
  if (handle.length < VALIDATION_LIMITS.handleMin) return null;
  const path = `directory/${handle}`;
  try {
    const snap = await getDoc(doc(db, 'directory', handle));
    if (!snap.exists()) return null;
    return snap.data() as DirectoryEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerInteractAccount(
  authUser: User,
  rawHandle: string,
  displayNameInput: string
): Promise<UserProfile> {
  const handle = normalizeHandle(rawHandle);
  const address = `${handle}@interact.mail`;
  const displayName = clampStr(displayNameInput || authUser.displayName || handle, VALIDATION_LIMITS.displayNameMax);

  // Check if handle is already taken by another UID
  const existingDir = await lookupDirectoryHandle(handle);
  if (existingDir && existingDir.uid !== authUser.uid) {
    throw new Error(`The address ${address} is already registered. Please choose another handle.`);
  }

  const keys = await generateIdentityKeyPair();
  savePrivateKeyLocally(authUser.uid, keys.privateKeyPkcs8);

  const profilePayload: Omit<UserProfile, 'createdAt' | 'updatedAt'> & {
    createdAt: ReturnType<typeof serverTimestamp>;
    updatedAt: ReturnType<typeof serverTimestamp>;
  } = {
    uid: authUser.uid,
    displayName,
    email: clampStr(authUser.email || address, VALIDATION_LIMITS.emailMax),
    handle,
    address,
    publicKeySpki: keys.publicKeySpki,
    keyFingerprint: keys.keyFingerprint,
    backupEnabled: true,
    backupFrequency: 'daily',
    notificationsEnabled: true,
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    ssoEnabled: false,
    ssoEntityId: '',
    ssoMetadataUrl: '',
    ssoProvider: 'SAML 2.0',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const directoryPayload = {
    uid: authUser.uid,
    handle,
    address,
    displayName,
    publicKeySpki: keys.publicKeySpki,
    keyFingerprint: keys.keyFingerprint,
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', authUser.uid), profilePayload);
    batch.set(doc(db, 'directory', handle), directoryPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${authUser.uid}`);
  }

  const saved = await fetchUserProfile(authUser.uid);
  if (!saved) {
    throw new Error('Account created but could not reload profile.');
  }
  return saved;
}

export async function ensureLocalKeysSynced(profile: UserProfile): Promise<boolean> {
  const existing = loadPrivateKeyLocally(profile.uid);
  return !!existing;
}

export async function rotateUserKeys(profile: UserProfile): Promise<{ publicKeySpki: string; keyFingerprint: string }> {
  const keys = await generateIdentityKeyPair();
  savePrivateKeyLocally(profile.uid, keys.privateKeyPkcs8);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      publicKeySpki: keys.publicKeySpki,
      keyFingerprint: keys.keyFingerprint,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'directory', profile.handle), {
      publicKeySpki: keys.publicKeySpki,
      keyFingerprint: keys.keyFingerprint,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { publicKeySpki: keys.publicKeySpki, keyFingerprint: keys.keyFingerprint };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function updateUserPreferences(
  uid: string,
  patch: Partial<Pick<UserProfile, 'displayName' | 'theme' | 'notificationsEnabled'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateBackupPreferences(
  uid: string,
  backupEnabled: boolean,
  backupFrequency: 'daily' | 'weekly' | 'manual'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      backupEnabled,
      backupFrequency,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateSsoSettings(
  uid: string,
  ssoEnabled: boolean,
  ssoEntityId: string,
  ssoMetadataUrl: string,
  ssoProvider: 'SAML 2.0' | 'OIDC' | 'Okta' | 'Microsoft Entra'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ssoEnabled,
      ssoEntityId: clampStr(ssoEntityId, VALIDATION_LIMITS.ssoEntityIdMax),
      ssoMetadataUrl: clampStr(ssoMetadataUrl, VALIDATION_LIMITS.ssoMetadataUrlMax),
      ssoProvider,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export function evaluateSmartFilters(
  message: { senderAddress: string; subject: string; body: string },
  filters: SmartFilter[]
): { labels: string[]; isStarred: boolean; folder: FolderId; isRead: boolean } {
  const labels = new Set<string>();
  let isStarred = false;
  let folder: FolderId = 'inbox';
  let isRead = false;

  for (const f of filters) {
    if (!f.enabled) continue;
    const target = f.matchValue.toLowerCase();
    const fieldVal =
      f.matchField === 'from'
        ? message.senderAddress
        : f.matchField === 'subject'
          ? message.subject
          : message.body;
    if (fieldVal.toLowerCase().includes(target)) {
      if (f.action === 'label' && f.targetLabel) labels.add(f.targetLabel);
      if (f.action === 'star') isStarred = true;
      if (f.action === 'archive') folder = 'archive';
      if (f.action === 'markRead') isRead = true;
    }
  }

  return {
    labels: Array.from(labels).slice(0, VALIDATION_LIMITS.labelsMaxCount),
    isStarred,
    folder,
    isRead,
  };
}

export interface ComposePayload {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  useE2EE: boolean;
  attachments: AttachmentItem[];
  draftId?: string;
  threadId?: string;
}

export async function sendEmailMessage(
  sender: UserProfile,
  payload: ComposePayload
): Promise<{ deliveredToInteractUser: boolean; encrypted: boolean; messageId: string }> {
  const recipientAddress = clampStr(payload.to.toLowerCase(), VALIDATION_LIMITS.emailMax);
  const ccAddress = clampStr(payload.cc || '', VALIDATION_LIMITS.ccMax);
  const subject = clampStr(payload.subject || '(No Subject)', VALIDATION_LIMITS.subjectMax);
  const plainBody = payload.body.slice(0, VALIDATION_LIMITS.bodyMax);
  const snippet = plainBody.replace(/\s+/g, ' ').trim().slice(0, VALIDATION_LIMITS.snippetMax) || 'No preview available';
  const safeAttachments = payload.attachments.slice(0, VALIDATION_LIMITS.attachmentsMaxCount);
  const threadId = payload.threadId || generateSafeId('thr');
  const sentMsgId = payload.draftId || generateSafeId('msg');

  const handle = extractInteractHandleFromAddress(recipientAddress);
  const recipientEntry = handle ? await lookupDirectoryHandle(handle) : null;
  const shouldEncrypt = Boolean(payload.useE2EE && recipientEntry?.publicKeySpki);

  // Encrypt a personal copy for Sender's Sent folder if sender has a public key
  let sentBody = plainBody;
  let sentEncryptedKey = '';
  let sentIv = '';
  let sentAlgo: 'RSA-OAEP-AES-GCM-256' | 'TLS' = 'TLS';
  let sentIsEncrypted = false;
  let sentSnippet = snippet;

  if (shouldEncrypt && sender.publicKeySpki) {
    const encryptedForSelf = await encryptHybridMessage(plainBody, sender.publicKeySpki);
    sentBody = encryptedForSelf.ciphertext;
    sentEncryptedKey = encryptedForSelf.encryptedKey;
    sentIv = encryptedForSelf.iv;
    sentAlgo = 'RSA-OAEP-AES-GCM-256';
    sentIsEncrypted = true;
    sentSnippet = 'Encrypted message — decrypted locally in your browser.';
  }

  try {
    const sentDocRef = doc(db, 'users', sender.uid, 'messages', sentMsgId);
    if (payload.draftId) {
      await updateDoc(sentDocRef, {
        recipientAddress,
        ccAddress,
        subject,
        snippet: sentSnippet,
        body: sentBody,
        isEncrypted: sentIsEncrypted,
        encryptionAlgo: sentAlgo,
        encryptedKey: sentEncryptedKey,
        iv: sentIv,
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        folder: 'sent',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(sentDocRef, {
        ownerId: sender.uid,
        threadId,
        senderUid: sender.uid,
        senderName: clampStr(sender.displayName, 100),
        senderAddress: sender.address,
        recipientAddress,
        ccAddress,
        subject,
        snippet: sentSnippet,
        body: sentBody,
        isEncrypted: sentIsEncrypted,
        encryptionAlgo: sentAlgo,
        encryptedKey: sentEncryptedKey,
        iv: sentIv,
        folder: 'sent',
        isRead: true,
        isStarred: false,
        labels: [],
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Real cross-user inbox delivery when recipient is registered in Interact Mail directory
    if (recipientEntry && recipientEntry.uid !== sender.uid) {
      const inboxMsgId = generateSafeId('msg');
      let recipientBody = plainBody;
      let recipientKey = '';
      let recipientIv = '';
      let recipientAlgo: 'RSA-OAEP-AES-GCM-256' | 'TLS' = 'TLS';
      let recipientIsEncrypted = false;
      let recipientSnippet = snippet;

      if (shouldEncrypt && recipientEntry.publicKeySpki) {
        const encryptedForRecipient = await encryptHybridMessage(plainBody, recipientEntry.publicKeySpki);
        recipientBody = encryptedForRecipient.ciphertext;
        recipientKey = encryptedForRecipient.encryptedKey;
        recipientIv = encryptedForRecipient.iv;
        recipientAlgo = 'RSA-OAEP-AES-GCM-256';
        recipientIsEncrypted = true;
        recipientSnippet = 'End-to-end encrypted message';
      }

      await setDoc(doc(db, 'users', recipientEntry.uid, 'messages', inboxMsgId), {
        ownerId: recipientEntry.uid,
        threadId,
        senderUid: sender.uid,
        senderName: clampStr(sender.displayName, 100),
        senderAddress: sender.address,
        recipientAddress: recipientEntry.address,
        ccAddress,
        subject,
        snippet: recipientSnippet,
        body: recipientBody,
        isEncrypted: recipientIsEncrypted,
        encryptionAlgo: recipientAlgo,
        encryptedKey: recipientKey,
        iv: recipientIv,
        folder: 'inbox',
        isRead: false,
        isStarred: false,
        labels: [],
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { deliveredToInteractUser: true, encrypted: recipientIsEncrypted, messageId: sentMsgId };
    }

    // If user sent to themselves
    if (recipientEntry && recipientEntry.uid === sender.uid) {
      const selfInboxId = generateSafeId('msg');
      await setDoc(doc(db, 'users', sender.uid, 'messages', selfInboxId), {
        ownerId: sender.uid,
        threadId,
        senderUid: sender.uid,
        senderName: clampStr(sender.displayName, 100),
        senderAddress: sender.address,
        recipientAddress: sender.address,
        ccAddress,
        subject,
        snippet: sentSnippet,
        body: sentBody,
        isEncrypted: sentIsEncrypted,
        encryptionAlgo: sentAlgo,
        encryptedKey: sentEncryptedKey,
        iv: sentIv,
        folder: 'inbox',
        isRead: false,
        isStarred: false,
        labels: [],
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { deliveredToInteractUser: true, encrypted: sentIsEncrypted, messageId: sentMsgId };
    }

    return { deliveredToInteractUser: false, encrypted: sentIsEncrypted, messageId: sentMsgId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${sender.uid}/messages`);
  }
}

export async function saveDraftMessage(sender: UserProfile, payload: ComposePayload): Promise<string> {
  const draftId = payload.draftId || generateSafeId('drf');
  const docRef = doc(db, 'users', sender.uid, 'messages', draftId);
  const recipientAddress = clampStr(payload.to || sender.address, VALIDATION_LIMITS.emailMax);
  const ccAddress = clampStr(payload.cc || '', VALIDATION_LIMITS.ccMax);
  const subject = clampStr(payload.subject || '(Draft)', VALIDATION_LIMITS.subjectMax);
  const body = payload.body.slice(0, VALIDATION_LIMITS.bodyMax);
  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, VALIDATION_LIMITS.snippetMax) || 'Empty draft';
  const safeAttachments = payload.attachments.slice(0, VALIDATION_LIMITS.attachmentsMaxCount);

  try {
    if (payload.draftId) {
      await updateDoc(docRef, {
        recipientAddress,
        ccAddress,
        subject,
        snippet,
        body,
        isEncrypted: false,
        encryptionAlgo: 'TLS',
        encryptedKey: '',
        iv: '',
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        folder: 'drafts',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: sender.uid,
        threadId: payload.threadId || generateSafeId('thr'),
        senderUid: sender.uid,
        senderName: clampStr(sender.displayName, 100),
        senderAddress: sender.address,
        recipientAddress,
        ccAddress,
        subject,
        snippet,
        body,
        isEncrypted: false,
        encryptionAlgo: 'TLS',
        encryptedKey: '',
        iv: '',
        folder: 'drafts',
        isRead: true,
        isStarred: false,
        labels: [],
        attachments: safeAttachments,
        hasAttachments: safeAttachments.length > 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return draftId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${sender.uid}/messages/${draftId}`);
  }
}

export async function updateMessageTriage(
  uid: string,
  messageId: string,
  patch: Partial<Pick<MailMessage, 'isRead' | 'isStarred' | 'folder' | 'labels'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'messages', messageId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/messages/${messageId}`);
  }
}

export async function deleteMessagePermanently(uid: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/messages/${messageId}`);
  }
}

// Explicit user action only (never runs on mount/empty snapshot)
export async function seedStarterWorkspace(profile: UserProfile): Promise<void> {
  const batch = writeBatch(db);
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const starterMessages = [
    {
      senderName: 'Interact Security Team',
      senderAddress: 'security@interact.mail',
      subject: 'Your Zero-Knowledge Encryption Keys Are Active',
      body: `Welcome to Interact Mail, ${profile.displayName}.\n\nYour dedicated address (${profile.address}) is now active with a browser-generated RSA-OAEP 2048-bit keypair and AES-GCM 256-bit message encryption.\n\nPublic key fingerprint:\n${profile.keyFingerprint}\n\nYour private key never leaves this device. Visit Security & Admin > Encryption Vault to export an encrypted recovery snapshot or configure third-party IMAP/SMTP bridge settings.\n\n— Interact Security Engineering`,
      labels: ['Security'],
      isStarred: true,
      useEncrypt: true,
    },
    {
      senderName: 'Clara Lindqvist',
      senderAddress: 'clara.lindqvist@nordicsec.org',
      subject: 'Q4 Independent Cryptographic Audit Summary',
      body: `Hi ${profile.displayName},\n\nFollowing the third-party review of Interact Mail's client-side encryption pipeline, the executive summary is now published in the Compliance & Audits tab.\n\nKey highlights:\n- Zero critical or high findings across key derivation and storage layers\n- GDPR data residency and HIPAA BAA readiness controls verified\n- Reproducible open-source build hashes available for public audit\n\nLet me know if your enterprise team needs the full signed PDF packet.\n\nBest regards,\nClara`,
      labels: ['Work', 'Security'],
      isStarred: false,
      useEncrypt: false,
    },
    {
      senderName: 'Marcus Chen',
      senderAddress: 'marcus@interact.mail',
      subject: 'Custom Domain DNS & SSO Onboarding',
      body: `Hello,\n\nWe've prepared your workspace for custom domain registration and SAML 2.0 / OIDC single sign-on.\n\nWhenever you're ready, open Security & Admin > Custom Domains to add your organization's domain and copy the MX, SPF, DKIM, and DMARC records.\n\nBest,\nMarcus Chen\nPrincipal Support Engineer`,
      labels: ['Work'],
      isStarred: false,
      useEncrypt: false,
    },
    {
      senderName: 'Billing Ledger',
      senderAddress: 'receipts@interact.mail',
      subject: 'Encrypted Cloud Backup Schedule Enabled',
      body: `Your automated daily vault backup schedule has been initialized for ${profile.address}.\n\nAll snapshots use client-side PBKDF2-SHA256 + AES-GCM-256 encryption before leaving your browser. You can trigger a manual encrypted export anytime under Security & Admin > Backups.`,
      labels: ['Invoices'],
      isStarred: false,
      useEncrypt: false,
    },
  ];

  for (const m of starterMessages) {
    const id = generateSafeId('msg');
    let body = m.body;
    let encryptedKey = '';
    let iv = '';
    let isEncrypted = false;
    let encryptionAlgo: 'RSA-OAEP-AES-GCM-256' | 'TLS' = 'TLS';
    let snippet = m.body.replace(/\s+/g, ' ').trim().slice(0, VALIDATION_LIMITS.snippetMax);

    if (m.useEncrypt && profile.publicKeySpki) {
      const enc = await encryptHybridMessage(m.body, profile.publicKeySpki);
      body = enc.ciphertext;
      encryptedKey = enc.encryptedKey;
      iv = enc.iv;
      isEncrypted = true;
      encryptionAlgo = 'RSA-OAEP-AES-GCM-256';
      snippet = 'End-to-end encrypted message — click to view decrypted contents.';
    }

    batch.set(doc(db, 'users', profile.uid, 'messages', id), {
      ownerId: profile.uid,
      threadId: generateSafeId('thr'),
      senderUid: profile.uid,
      senderName: m.senderName,
      senderAddress: m.senderAddress,
      recipientAddress: profile.address,
      ccAddress: '',
      subject: m.subject,
      snippet,
      body,
      isEncrypted,
      encryptionAlgo,
      encryptedKey,
      iv,
      folder: 'inbox',
      isRead: false,
      isStarred: m.isStarred,
      labels: m.labels,
      attachments: [],
      hasAttachments: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Add 2 helpful starter contacts and 1 starter event (total <= 10 docs)
  batch.set(doc(db, 'users', profile.uid, 'contacts', generateSafeId('cnt')), {
    ownerId: profile.uid,
    name: 'Clara Lindqvist',
    email: 'clara.lindqvist@nordicsec.org',
    company: 'Nordic Security Labs',
    role: 'Lead Cryptographic Auditor',
    phone: '+46 8 555 0194',
    group: 'Security',
    notes: 'Independent auditor handling SOC 2 Type II readiness review.',
    keyFingerprint: '9F4A:22B1:7C08:D3E5:118A:4C90:E2F1:6A0B',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', profile.uid, 'contacts', generateSafeId('cnt')), {
    ownerId: profile.uid,
    name: 'Marcus Chen',
    email: 'marcus@interact.mail',
    company: 'Interact Mail',
    role: 'Principal Support Engineer',
    phone: '+1 415 555 0148',
    group: 'Enterprise',
    notes: '24/7 priority contact for custom domains and SSO setup.',
    keyFingerprint: '3D8E:A019:55C2:4F11:88B0:91CD:7E2A:04F6',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', profile.uid, 'events', generateSafeId('evt')), {
    ownerId: profile.uid,
    title: 'Security & Key Rotation Review',
    date: todayStr,
    startTime: '10:30',
    endTime: '11:15',
    location: 'Encrypted Video Room',
    attendees: ['clara.lindqvist@nordicsec.org', profile.address],
    description: 'Quarterly review of RSA-OAEP key rotation policy, DNSSEC/DKIM alignment, and backup restore test.',
    color: 'cobalt',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', profile.uid, 'filters', generateSafeId('flt')), {
    ownerId: profile.uid,
    name: 'Tag Security Notices',
    matchField: 'subject',
    matchValue: 'Audit',
    action: 'label',
    targetLabel: 'Security',
    enabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${profile.uid}/starterSeed`);
  }
}

// ---------------- Contacts CRUD ----------------
export async function saveContact(uid: string, contact: Omit<Contact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string): Promise<void> {
  const id = existingId || generateSafeId('cnt');
  const docRef = doc(db, 'users', uid, 'contacts', id);
  try {
    if (existingId) {
      await updateDoc(docRef, {
        name: clampStr(contact.name, VALIDATION_LIMITS.contactNameMax),
        email: clampStr(contact.email, VALIDATION_LIMITS.emailMax),
        company: clampStr(contact.company, VALIDATION_LIMITS.contactCompanyMax),
        role: clampStr(contact.role, VALIDATION_LIMITS.contactRoleMax),
        phone: clampStr(contact.phone, VALIDATION_LIMITS.contactPhoneMax),
        group: contact.group,
        notes: clampStr(contact.notes, VALIDATION_LIMITS.contactNotesMax),
        keyFingerprint: clampStr(contact.keyFingerprint, VALIDATION_LIMITS.keyFingerprintMax),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        name: clampStr(contact.name, VALIDATION_LIMITS.contactNameMax),
        email: clampStr(contact.email, VALIDATION_LIMITS.emailMax),
        company: clampStr(contact.company, VALIDATION_LIMITS.contactCompanyMax),
        role: clampStr(contact.role, VALIDATION_LIMITS.contactRoleMax),
        phone: clampStr(contact.phone, VALIDATION_LIMITS.contactPhoneMax),
        group: contact.group,
        notes: clampStr(contact.notes, VALIDATION_LIMITS.contactNotesMax),
        keyFingerprint: clampStr(contact.keyFingerprint, VALIDATION_LIMITS.keyFingerprintMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/contacts/${id}`);
  }
}

export async function removeContact(uid: string, contactId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/contacts/${contactId}`);
  }
}

// ---------------- Calendar Events CRUD ----------------
export async function saveCalendarEvent(
  uid: string,
  event: Omit<CalendarEvent, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<void> {
  const id = existingId || generateSafeId('evt');
  const docRef = doc(db, 'users', uid, 'events', id);
  const cleanAttendees = event.attendees.map((a) => clampStr(a, 160)).filter(Boolean).slice(0, VALIDATION_LIMITS.attendeesMaxCount);
  try {
    if (existingId) {
      await updateDoc(docRef, {
        title: clampStr(event.title, VALIDATION_LIMITS.eventTitleMax),
        date: event.date,
        startTime: event.startTime,
        endTime: event.endTime,
        location: clampStr(event.location, VALIDATION_LIMITS.eventLocationMax),
        attendees: cleanAttendees,
        description: clampStr(event.description, VALIDATION_LIMITS.eventDescriptionMax),
        color: event.color,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        title: clampStr(event.title, VALIDATION_LIMITS.eventTitleMax),
        date: event.date,
        startTime: event.startTime,
        endTime: event.endTime,
        location: clampStr(event.location, VALIDATION_LIMITS.eventLocationMax),
        attendees: cleanAttendees,
        description: clampStr(event.description, VALIDATION_LIMITS.eventDescriptionMax),
        color: event.color,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/events/${id}`);
  }
}

export async function removeCalendarEvent(uid: string, eventId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/events/${eventId}`);
  }
}

// ---------------- Smart Filters CRUD ----------------
export async function saveSmartFilter(
  uid: string,
  filter: Omit<SmartFilter, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateSafeId('flt');
  try {
    await setDoc(doc(db, 'users', uid, 'filters', id), {
      ownerId: uid,
      name: clampStr(filter.name, VALIDATION_LIMITS.filterNameMax),
      matchField: filter.matchField,
      matchValue: clampStr(filter.matchValue, VALIDATION_LIMITS.filterValueMax),
      action: filter.action,
      targetLabel: clampStr(filter.targetLabel, VALIDATION_LIMITS.labelMaxLen),
      enabled: filter.enabled,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/filters/${id}`);
  }
}

export async function toggleSmartFilter(uid: string, filterId: string, enabled: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'filters', filterId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/filters/${filterId}`);
  }
}

export async function removeSmartFilter(uid: string, filterId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'filters', filterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/filters/${filterId}`);
  }
}

// ---------------- Custom Domains CRUD ----------------
export async function addCustomDomain(uid: string, domainName: string): Promise<void> {
  const cleanDomain = clampStr(domainName.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), VALIDATION_LIMITS.domainNameMax);
  const id = generateSafeId('dom');
  const token = `interact-verify=${generateSafeId('t').slice(0, 24)}`;
  try {
    await setDoc(doc(db, 'users', uid, 'domains', id), {
      ownerId: uid,
      domainName: cleanDomain,
      verificationToken: token,
      status: 'pending',
      dkimSelector: 'im2026._domainkey',
      mxRecord: '10 mx1.interact.mail / 20 mx2.interact.mail',
      spfRecord: 'v=spf1 include:_spf.interact.mail ~all',
      dmarcRecord: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${cleanDomain}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/domains/${id}`);
  }
}

export async function markDomainVerified(uid: string, domainId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'domains', domainId), {
      status: 'verified',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/domains/${domainId}`);
  }
}

export async function removeCustomDomain(uid: string, domainId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'domains', domainId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/domains/${domainId}`);
  }
}

// ---------------- RBAC Team Members CRUD ----------------
export async function addTeamMember(
  uid: string,
  member: Pick<TeamMember, 'name' | 'email' | 'role'>
): Promise<void> {
  const id = generateSafeId('mem');
  try {
    await setDoc(doc(db, 'users', uid, 'teamMembers', id), {
      ownerId: uid,
      name: clampStr(member.name, VALIDATION_LIMITS.displayNameMax),
      email: clampStr(member.email.toLowerCase(), VALIDATION_LIMITS.emailMax),
      role: member.role,
      status: 'invited',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/teamMembers/${id}`);
  }
}

export async function updateTeamMemberRole(uid: string, memberId: string, role: TeamMember['role']): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'teamMembers', memberId), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/teamMembers/${memberId}`);
  }
}

export async function removeTeamMember(uid: string, memberId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'teamMembers', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/teamMembers/${memberId}`);
  }
}

// ---------------- API Keys CRUD ----------------
export async function createApiKeyRecord(
  uid: string,
  name: string,
  keyPrefix: string,
  keyHash: string,
  scope: ApiKeyRecord['scope']
): Promise<void> {
  const id = generateSafeId('key');
  try {
    await setDoc(doc(db, 'users', uid, 'apiKeys', id), {
      ownerId: uid,
      name: clampStr(name, 80),
      keyPrefix: clampStr(keyPrefix, 32),
      keyHash: clampStr(keyHash, 128),
      scope,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/apiKeys/${id}`);
  }
}

export async function revokeApiKeyRecord(uid: string, keyId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'apiKeys', keyId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/apiKeys/${keyId}`);
  }
}

// ---------------- Encrypted Backups ----------------
export async function recordBackupSnapshot(
  uid: string,
  label: string,
  itemCount: number,
  sizeBytes: number,
  checksum: string
): Promise<void> {
  const id = generateSafeId('bkp');
  try {
    await setDoc(doc(db, 'users', uid, 'backups', id), {
      ownerId: uid,
      label: clampStr(label, 120),
      itemCount,
      sizeBytes,
      encryptionScheme: 'PBKDF2-SHA256 + AES-GCM-256',
      checksum: clampStr(checksum, 128),
      status: 'completed',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/backups/${id}`);
  }
}

// ---------------- Support Tickets ----------------
export async function createSupportTicket(
  uid: string,
  ticket: Pick<SupportTicket, 'subject' | 'category' | 'priority' | 'message'>
): Promise<void> {
  const id = generateSafeId('tkt');
  try {
    await setDoc(doc(db, 'users', uid, 'supportTickets', id), {
      ownerId: uid,
      subject: clampStr(ticket.subject, VALIDATION_LIMITS.ticketSubjectMax),
      category: ticket.category,
      priority: ticket.priority,
      message: clampStr(ticket.message, VALIDATION_LIMITS.ticketMessageMax),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/supportTickets/${id}`);
  }
}

export async function resolveSupportTicket(uid: string, ticketId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'supportTickets', ticketId), {
      status: 'resolved',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/supportTickets/${ticketId}`);
  }
}

// ---------------- One-time fetch helper for collection lists ----------------
export async function listUserSubcollection<T extends { id: string }>(
  uid: string,
  subcollection: string,
  maxItems = 50
): Promise<T[]> {
  const path = `users/${uid}/${subcollection}`;
  try {
    const q = query(
      collection(db, 'users', uid, subcollection),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) } as T));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
