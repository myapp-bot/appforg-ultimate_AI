import { downloadTextFile } from '../domain/domain';
import type { WorkspaceState } from '../types';

const LOCAL_BACKUPS_KEY = 'appforge_local_backups_v1';
const AUTO_BACKUP_KEY = 'appforge_auto_backup_enabled';
const MAX_LOCAL_SNAPSHOTS = 5;

const IDB_NAME = 'appforge_backup_handles';
const IDB_VERSION = 1;
const IDB_STORE = 'dirs';
const DIR_KEY = 'download_backup_dir';

export interface LocalBackupSnapshot {
  id: string;
  createdAt: string;
  filename: string;
  sizeBytes: number;
  summary: {
    clients: number;
    products: number;
    quotes: number;
    invoices: number;
    licenses: number;
    blueprints: number;
  };
  json: string;
}

export function buildWorkspaceBackupJson(state: WorkspaceState): {
  filename: string;
  json: string;
  summary: LocalBackupSnapshot['summary'];
} {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const filename = `appforge-backup-v2-${stamp}.json`;
  const payload = {
    schema: 2,
    exportedAt: now.toISOString(),
    company: state.config,
    counters: state.counters,
    clients: state.clients,
    leads: state.leads,
    products: state.products,
    quotes: state.quotes,
    orders: state.orders,
    invoices: state.invoices,
    credits: state.credits,
    payments: state.payments,
    projects: state.projects,
    licenses: state.licenses,
    operations: state.operations,
    blueprints: state.blueprints,
  };
  const json = JSON.stringify(payload, null, 2);
  return {
    filename,
    json,
    summary: {
      clients: state.clients.length,
      products: state.products.length,
      quotes: state.quotes.length,
      invoices: state.invoices.length,
      licenses: state.licenses.length,
      blueprints: state.blueprints.length,
    },
  };
}

export function listLocalBrowserBackups(): LocalBackupSnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_BACKUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalBackupSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalBrowserBackup(state: WorkspaceState): LocalBackupSnapshot {
  const { filename, json, summary } = buildWorkspaceBackupJson(state);
  const snap: LocalBackupSnapshot = {
    id: `bak-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    filename,
    sizeBytes: new Blob([json]).size,
    summary,
    json,
  };
  const existing = listLocalBrowserBackups();
  let next = [snap, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS);
  while (next.length > 0) {
    try {
      localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(next));
      return snap;
    } catch {
      // Evict oldest snapshot if localStorage quota is tight
      if (next.length === 1) break;
      next = next.slice(0, next.length - 1);
    }
  }
  return snap;
}

export function deleteLocalBrowserBackup(id: string): LocalBackupSnapshot[] {
  const next = listLocalBrowserBackups().filter((b) => b.id !== id);
  try {
    localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getAutoBackupEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  const v = localStorage.getItem(AUTO_BACKUP_KEY);
  return v === null ? true : v === '1';
}

export function setAutoBackupEnabled(enabled: boolean) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(AUTO_BACKUP_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

// ---------- File System Access API for Download/Backup folder ----------
interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB indisponible.'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error('Erreur IndexedDB'));
  });
}

async function saveDirHandle(handle: DirectoryHandleLike): Promise<void> {
  const db = await openHandlesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error('Impossible de mémoriser le dossier.'));
    });
  } finally {
    db.close();
  }
}

export async function getSavedBackupDirHandle(): Promise<DirectoryHandleLike | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return null;
  try {
    const db = await openHandlesDb();
    try {
      return await new Promise<DirectoryHandleLike | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(DIR_KEY);
        req.onsuccess = () => resolve((req.result as DirectoryHandleLike | undefined) || null);
        req.onerror = () => resolve(null);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearSavedBackupDirHandle(): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;
  try {
    const db = await openHandlesDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(DIR_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function pickDownloadBackupDirectory(): Promise<{ name: string } | null> {
  if (!supportsDirectoryPicker()) {
    throw new Error('Sélection directe de dossier non supportée dans cet aperçu/navigateur.');
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }) => Promise<DirectoryHandleLike>;
  }).showDirectoryPicker;
  const handle = await picker({ id: 'appforge-backup-dir', mode: 'readwrite', startIn: 'downloads' });
  await saveDirHandle(handle);
  return { name: handle.name };
}

export async function exportBackupToLocalAndDownloads(state: WorkspaceState): Promise<{
  snapshot: LocalBackupSnapshot;
  delivery: 'directory' | 'download';
  folderName?: string;
}> {
  const snapshot = saveLocalBrowserBackup(state);
  const handle = await getSavedBackupDirHandle();
  if (handle) {
    try {
      let perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (perm !== 'granted' && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const fileHandle = await handle.getFileHandle(snapshot.filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(snapshot.json);
        await writable.close();
        return { snapshot, delivery: 'directory', folderName: handle.name };
      }
    } catch {
      // Fallback to browser download below if handle permission fails
    }
  }
  downloadTextFile(`Backup-${snapshot.filename}`, snapshot.json, 'application/json');
  return { snapshot, delivery: 'download' };
}
