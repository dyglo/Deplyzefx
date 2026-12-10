import type { StorageAdapter, WorkspaceBackupSnapshot } from './types.ts';

const DB_NAME = 'deplyzefx-workspace';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const MIGRATED_FLAG = '__deplyze_localstorage_migrated_v1__';

const MANAGED_PREFIXES = ['deplyzeview.', 'deplyze.', 'vela.workspace.'] as const;

export function isManagedStorageKey(key: string): boolean {
  return MANAGED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function validateBackupSnapshot(raw: unknown): WorkspaceBackupSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Backup file must be a JSON object.');
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.version !== 1) {
    throw new Error('Unsupported backup snapshot version.');
  }
  if (!candidate.entries || typeof candidate.entries !== 'object' || Array.isArray(candidate.entries)) {
    throw new Error('Backup snapshot is missing entries.');
  }
  const entries: Record<string, string> = {};
  for (const [key, value] of Object.entries(candidate.entries as Record<string, unknown>)) {
    if (!isManagedStorageKey(key)) continue;
    if (typeof value !== 'string') {
      throw new Error(`Invalid backup value for key "${key}".`);
    }
    entries[key] = value;
  }
  if (Object.keys(entries).length === 0) {
    throw new Error('Backup file contains no Deplyze workspace keys.');
  }
  return {
    version: 1,
    app: candidate.app === 'deplyzeview' ? 'deplyzeview' : 'deplyzefx',
    exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : new Date().toISOString(),
    entries,
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGetAll(db: IDBDatabase): Promise<Map<string, string>> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const entries = new Map<string, string>();
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            entries.set(cursor.key, cursor.value);
          }
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve(entries);
      tx.onerror = () => resolve(entries);
      tx.onabort = () => resolve(entries);
    } catch {
      resolve(new Map());
    }
  });
}

function idbPut(db: IDBDatabase, key: string, value: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbDelete(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * IndexedDB-backed StorageAdapter with synchronous hydrated cache so VelaWorkspace
 * and existing Storage readers hydrate synchronously while bypassing localStorage's
 * 5 MB browser cap. Transparently migrates existing localStorage keys on first boot.
 */
export class IndexedDbStorageAdapter implements StorageAdapter {
  private db: IDBDatabase | null = null;
  private readonly cache = new Map<string, string>();
  private readonly pending = new Set<Promise<void>>();
  private hydrated = false;
  private hydratePromise: Promise<void> | null = null;
  private _backend: 'indexeddb' | 'localStorage' | 'memory' = 'memory';
  private readonly app: 'deplyzefx' | 'deplyzeview';

  constructor(app: 'deplyzefx' | 'deplyzeview' = 'deplyzefx') {
    this.app = app;
    this.seedFromLocalStorage();
  }

  get backend() {
    return this._backend;
  }

  private seedFromLocalStorage() {
    const ls = safeLocalStorage();
    if (!ls) return;
    this._backend = 'localStorage';
    try {
      for (let i = 0; i < ls.length; i++) {
        const key = ls.key(i);
        if (!key || !isManagedStorageKey(key)) continue;
        const value = ls.getItem(key);
        if (typeof value === 'string') this.cache.set(key, value);
      }
    } catch {
      /* Ignore privacy-mode storage errors. */
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    if (this.hydratePromise) return this.hydratePromise;
    this.hydratePromise = (async () => {
      const db = await openWorkspaceDb();
      if (!db) {
        this.hydrated = true;
        return;
      }
      this.db = db;
      this._backend = 'indexeddb';
      const stored = await idbGetAll(db);
      const alreadyMigrated = stored.has(MIGRATED_FLAG);

      // IndexedDB is authoritative once populated; copy any unmigrated localStorage keys over.
      const toMigrate: Array<[string, string]> = [];
      for (const [key, value] of this.cache.entries()) {
        if (!stored.has(key) && !alreadyMigrated) {
          stored.set(key, value);
          toMigrate.push([key, value]);
        }
      }

      this.cache.clear();
      for (const [key, value] of stored.entries()) {
        if (key !== MIGRATED_FLAG) this.cache.set(key, value);
      }

      if (!alreadyMigrated) {
        for (const [key, value] of toMigrate) {
          await idbPut(db, key, value);
        }
        await idbPut(db, MIGRATED_FLAG, '1');
      }
      this.hydrated = true;
    })();
    return this.hydratePromise;
  }

  private track(promise: Promise<void>) {
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
  }

  get(key: string): string | null {
    return this.cache.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.cache.set(key, value);
    if (this.db) {
      this.track(idbPut(this.db, key, value));
      return;
    }
    const ls = safeLocalStorage();
    if (ls) {
      try {
        ls.setItem(key, value);
      } catch {
        /* Keep in-memory cache intact if localStorage quota is exceeded. */
      }
    }
  }

  remove(key: string): void {
    this.cache.delete(key);
    if (this.db) {
      this.track(idbDelete(this.db, key));
      return;
    }
    const ls = safeLocalStorage();
    if (ls) {
      try {
        ls.removeItem(key);
      } catch {
        /* Safe no-op. */
      }
    }
  }

  getItem(key: string): string | null {
    return this.get(key);
  }

  setItem(key: string, value: string): void {
    this.set(key, value);
  }

  removeItem(key: string): void {
    this.remove(key);
  }

  keys(prefix?: string): string[] {
    const all = [...this.cache.keys()];
    return prefix ? all.filter((key) => key.startsWith(prefix)) : all;
  }

  async flush(): Promise<void> {
    if (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  async exportSnapshot(): Promise<WorkspaceBackupSnapshot> {
    await this.hydrate();
    await this.flush();
    const entries: Record<string, string> = {};
    for (const [key, value] of this.cache.entries()) {
      if (isManagedStorageKey(key)) entries[key] = value;
    }
    return {
      version: 1,
      app: this.app,
      exportedAt: new Date().toISOString(),
      entries,
    };
  }

  async importSnapshot(raw: unknown): Promise<{ importedKeys: number }> {
    await this.hydrate();
    const snapshot = validateBackupSnapshot(raw);
    let importedKeys = 0;
    for (const [key, value] of Object.entries(snapshot.entries)) {
      this.set(key, value);
      importedKeys++;
    }
    await this.flush();
    return { importedKeys };
  }
}

/**
 * Desktop-compatible localStorage adapter with identical StorageAdapter API
 * (including JSON backup export/import) so desktop WebView2 profiles stay untouched.
 */
export class LocalStorageAdapter implements StorageAdapter {
  private readonly fallback = new Map<string, string>();
  readonly backend: 'localStorage' | 'memory';
  private readonly app: 'deplyzefx' | 'deplyzeview';

  constructor(app: 'deplyzefx' | 'deplyzeview' = 'deplyzeview') {
    this.app = app;
    this.backend = safeLocalStorage() ? 'localStorage' : 'memory';
  }

  async hydrate(): Promise<void> {
    /* localStorage is already synchronous. */
  }

  get(key: string): string | null {
    const ls = safeLocalStorage();
    if (ls) {
      try {
        return ls.getItem(key);
      } catch {
        return this.fallback.get(key) ?? null;
      }
    }
    return this.fallback.get(key) ?? null;
  }

  set(key: string, value: string): void {
    const ls = safeLocalStorage();
    if (ls) {
      ls.setItem(key, value);
      return;
    }
    this.fallback.set(key, value);
  }

  remove(key: string): void {
    const ls = safeLocalStorage();
    if (ls) {
      try {
        ls.removeItem(key);
      } catch {
        /* Ignore storage errors. */
      }
      return;
    }
    this.fallback.delete(key);
  }

  getItem(key: string): string | null {
    return this.get(key);
  }

  setItem(key: string, value: string): void {
    this.set(key, value);
  }

  removeItem(key: string): void {
    this.remove(key);
  }

  keys(prefix?: string): string[] {
    const ls = safeLocalStorage();
    const found: string[] = [];
    if (ls) {
      try {
        for (let i = 0; i < ls.length; i++) {
          const key = ls.key(i);
          if (key && (!prefix || key.startsWith(prefix))) found.push(key);
        }
        return found;
      } catch {
        /* Fall through to fallback map. */
      }
    }
    for (const key of this.fallback.keys()) {
      if (!prefix || key.startsWith(prefix)) found.push(key);
    }
    return found;
  }

  async flush(): Promise<void> {
    /* localStorage writes are synchronous. */
  }

  async exportSnapshot(): Promise<WorkspaceBackupSnapshot> {
    const entries: Record<string, string> = {};
    for (const key of this.keys()) {
      if (!isManagedStorageKey(key)) continue;
      const value = this.get(key);
      if (typeof value === 'string') entries[key] = value;
    }
    return {
      version: 1,
      app: this.app,
      exportedAt: new Date().toISOString(),
      entries,
    };
  }

  async importSnapshot(raw: unknown): Promise<{ importedKeys: number }> {
    const snapshot = validateBackupSnapshot(raw);
    let importedKeys = 0;
    for (const [key, value] of Object.entries(snapshot.entries)) {
      this.set(key, value);
      importedKeys++;
    }
    return { importedKeys };
  }
}
