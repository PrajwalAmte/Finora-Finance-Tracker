import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exists, readBytes, readCache, readText, remove, removeAll, write, writeCache } from './files';

type Row = Record<string, unknown> & { path: string };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('Disc', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('FileStorage', { keyPath: 'path' }).createIndex('by_folder', 'folder');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No storage'));
  });
}

async function rows(): Promise<Row[]> {
  const db = await open();
  const all = await new Promise<Row[]>(resolve => {
    const req = db.transaction('FileStorage').objectStore('FileStorage').getAll();
    req.onsuccess = () => resolve(req.result);
  });
  db.close();
  return all;
}

async function seed(list: Row[]): Promise<void> {
  const db = await open();
  await new Promise<void>(resolve => {
    const tx = db.transaction('FileStorage', 'readwrite');
    list.forEach(r => tx.objectStore('FileStorage').put(r));
    tx.oncomplete = () => resolve();
  });
  db.close();
}

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));

describe('files', () => {
  it('opens a vault stored by earlier versions of Finora', async () => {
    const file = (name: string, content: string): Row => ({ path: `/DATA/finora/${name}`, folder: '/DATA/finora', type: 'file', size: content.length, ctime: 1, mtime: 1, content });
    await seed([
      { path: '/DATA/finora', folder: '/DATA', type: 'directory', size: 0, ctime: 1, mtime: 1 },
      file('keyring.json', '{"version":1}'), file('vault.bin', 'AQID'), file('vault.bin.bak', 'AQI='),
    ]);
    expect(await exists('keyring.json')).toBe(true);
    expect(await readText('keyring.json')).toBe('{"version":1}');
    expect([...(await readBytes('vault.bin'))!]).toEqual([1, 2, 3]);
    expect([...(await readBytes('vault.bin.bak'))!]).toEqual([1, 2]);
  });

  it('keeps writing in that same format', async () => {
    await write('vault.bin', new Uint8Array([1, 2, 3]));
    await writeCache('nav.json', '{}');
    expect(await rows()).toEqual([
      { path: '/CACHE/finora/nav.json', folder: '/CACHE/finora', type: 'file', size: 2, ctime: expect.any(Number), mtime: expect.any(Number), content: '{}' },
      { path: '/DATA/finora/vault.bin', folder: '/DATA/finora', type: 'file', size: 4, ctime: expect.any(Number), mtime: expect.any(Number), content: 'AQID' },
    ]);
  });

  it('keeps the version before the last one when asked', async () => {
    for (const n of [1, 2, 3]) await write('vault.bin', new Uint8Array([n]), true);
    expect([...(await readBytes('vault.bin'))!]).toEqual([3]);
    expect([...(await readBytes('vault.bin.bak'))!]).toEqual([2]);
    await write('keyring.json', 'a');
    await write('keyring.json', 'b');
    expect(await exists('keyring.json.bak')).toBe(false);
  });

  it('answers null for a file that is not there', async () => {
    expect(await exists('vault.bin')).toBe(false);
    expect(await readText('keyring.json')).toBeNull();
    expect(await readBytes('vault.bin')).toBeNull();
    expect(await readCache('nav.json')).toBeNull();
  });

  it('removes one file, or everything', async () => {
    await write('passkey.json', '{}');
    await write('vault.bin', 'AQID');
    await remove('passkey.json');
    expect((await rows()).map(r => r.path)).toEqual(['/DATA/finora/vault.bin']);
    await writeCache('nav.json', '{}');
    await removeAll();
    expect(await rows()).toEqual([]);
  });

  it('says so when the browser refuses to save', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new DOMException('blocked', 'SecurityError'); } });
    await expect(write('vault.bin', 'AQID')).rejects.toThrow('blocked');
    expect(await readText('vault.bin')).toBeNull();
  });
});
