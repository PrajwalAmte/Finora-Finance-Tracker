import { fromB64, toB64 } from '../vault/crypto';

/**
 * Finora's files, kept in this browser's IndexedDB.
 *
 * Do not change these names or the shape of a record. People's vaults are already stored this way
 * (the format comes from Capacitor's Filesystem, which Finora used before), and nothing else has a
 * copy. files.test.ts holds the format in place.
 */
const DATABASE = 'Disc';
const STORE = 'FileStorage';
const DATA = '/DATA/finora';
const CACHE = '/CACHE/finora';

interface FileRecord {
  path: string;
  folder: string;
  type: 'file';
  size: number;
  ctime: number;
  mtime: number;
  /** Text as it is; bytes as base64. */
  content: string;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DATABASE, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'path' }).createIndex('by_folder', 'folder');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('This browser’s storage is not available'));
  });
}

/**
 * Runs one transaction and resolves once it is committed, so either all of it is stored or none.
 * The database is opened each time because iOS can drop a connection held while the app is away.
 */
async function transact<T>(mode: IDBTransactionMode, work: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? new Error('This browser’s storage is not available'));
    });
  } finally {
    db.close();
  }
}

async function find(folder: string, name: string): Promise<string | null> {
  const file = await transact('readonly', files => files.get(`${folder}/${name}`) as IDBRequest<FileRecord | undefined>);
  return file?.content ?? null;
}

async function read(folder: string, name: string): Promise<string | null> {
  try {
    return await find(folder, name);
  } catch {
    return null;
  }
}

function record(folder: string, name: string, content: string): FileRecord {
  const now = Date.now();
  return { path: `${folder}/${name}`, folder, type: 'file', size: content.length, ctime: now, mtime: now, content };
}

/** The only read that throws when storage is not available, so "cannot read" is never taken for "not there". */
export async function exists(name: string): Promise<boolean> {
  return (await find(DATA, name)) !== null;
}

export function readText(name: string): Promise<string | null> {
  return read(DATA, name);
}

export async function readBytes(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const content = await read(DATA, name);
  return content === null ? null : fromB64(content);
}

/** Replace a file. `keepBackup` moves the version it replaces to `<name>.bak` in the same transaction. */
export async function write(name: string, data: Uint8Array | string, keepBackup = false): Promise<void> {
  const next = record(DATA, name, typeof data === 'string' ? data : toB64(data));
  await transact('readwrite', files => {
    const current = files.get(next.path) as IDBRequest<FileRecord | undefined>;
    current.onsuccess = () => {
      if (keepBackup && current.result) files.put(record(DATA, `${name}.bak`, current.result.content));
      files.put(next);
    };
    return current;
  });
}

export async function remove(name: string): Promise<void> {
  await transact('readwrite', files => files.delete(`${DATA}/${name}`));
}

export async function removeAll(): Promise<void> {
  await transact('readwrite', files => files.clear());
}

/** Public data that can be downloaded again (fund prices). Not encrypted. */
export function readCache(name: string): Promise<string | null> {
  return read(CACHE, name);
}

export async function writeCache(name: string, data: string): Promise<void> {
  await transact('readwrite', files => files.put(record(CACHE, name, data)));
}
