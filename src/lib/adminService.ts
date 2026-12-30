import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { clampStr } from './validation';
import { AdminStats, AppConfig, DirectoryEntry, UserProfile } from '../types/mail';

export const CREATOR_ADMIN_EMAIL = 'mohaboys@gmail.com';

export const DEFAULT_APP_CONFIG: AppConfig = {
  registrationOpen: true,
  maintenanceMode: false,
  announcement: '',
  defaultStarterMail: true,
  updatedAt: null,
};

export function isCreatorUser(user: User | null | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.trim().toLowerCase() === CREATOR_ADMIN_EMAIL;
}

export async function fetchAppConfig(): Promise<AppConfig> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'settings'));
    if (!snap.exists()) return DEFAULT_APP_CONFIG;
    return snap.data() as AppConfig;
  } catch {
    // Gracefully fall back to defaults if offline or not yet initialized
    return DEFAULT_APP_CONFIG;
  }
}

export async function saveAppConfig(config: Omit<AppConfig, 'updatedAt'>): Promise<void> {
  try {
    await setDoc(doc(db, 'appConfig', 'settings'), {
      registrationOpen: Boolean(config.registrationOpen),
      maintenanceMode: Boolean(config.maintenanceMode),
      announcement: clampStr(config.announcement, 280),
      defaultStarterMail: Boolean(config.defaultStarterMail),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/settings');
  }
}

export interface CreatorDashboardData {
  directoryEntries: DirectoryEntry[];
  users: UserProfile[];
  totalAccounts: number;
  totalUsers: number;
  totalMessages: number;
  totalEncrypted: number;
  statsRecord: AdminStats | null;
}

export async function fetchCreatorDashboardData(): Promise<CreatorDashboardData> {
  let directoryEntries: DirectoryEntry[] = [];
  let users: UserProfile[] = [];
  let totalAccounts = 0;
  let totalUsers = 0;
  let totalMessages = 0;
  let totalEncrypted = 0;
  let statsRecord: AdminStats | null = null;

  try {
    const [dirSnap, usersSnap, dirCountSnap, usersCountSnap] = await Promise.all([
      getDocs(query(collection(db, 'directory'), limit(200))),
      getDocs(query(collection(db, 'users'), limit(200))),
      getCountFromServer(collection(db, 'directory')),
      getCountFromServer(collection(db, 'users')),
    ]);

    directoryEntries = dirSnap.docs.map((d) => d.data() as DirectoryEntry);
    users = usersSnap.docs.map((d) => d.data() as UserProfile);
    totalAccounts = dirCountSnap.data().count;
    totalUsers = usersCountSnap.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'directory|users');
  }

  // Exact aggregate counts of emails created across all mailboxes (no message bodies read)
  try {
    const msgCountSnap = await getCountFromServer(collectionGroup(db, 'messages'));
    totalMessages = msgCountSnap.data().count;
  } catch {
    totalMessages = 0;
  }

  try {
    const encCountSnap = await getCountFromServer(
      query(collectionGroup(db, 'messages'), where('isEncrypted', '==', true))
    );
    totalEncrypted = encCountSnap.data().count;
  } catch {
    totalEncrypted = 0;
  }

  try {
    const statSnap = await getDoc(doc(db, 'adminStats', 'global'));
    if (statSnap.exists()) statsRecord = statSnap.data() as AdminStats;
  } catch {
    statsRecord = null;
  }

  return {
    directoryEntries,
    users,
    totalAccounts,
    totalUsers,
    totalMessages,
    totalEncrypted,
    statsRecord,
  };
}

export async function syncAdminStatsRecord(
  totalAccounts: number,
  totalMessages: number,
  totalEncrypted: number
): Promise<void> {
  try {
    await setDoc(doc(db, 'adminStats', 'global'), {
      totalAccounts: Math.max(0, Math.floor(totalAccounts)),
      totalMessages: Math.max(0, Math.floor(totalMessages)),
      totalEncrypted: Math.max(0, Math.floor(totalEncrypted)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'adminStats/global');
  }
}

export async function deleteDirectoryAccount(handle: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'directory', handle));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `directory/${handle}`);
  }
}
