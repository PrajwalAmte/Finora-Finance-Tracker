import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A phone with empty storage: its own IndexedDB and its own copy of the session. */
async function newPhone() {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  return (await import('./session')).session;
}

describe('setting up a new phone from the cloud copy', () => {
  let session: Awaited<ReturnType<typeof newPhone>>;
  let code: string;
  let copy: Awaited<ReturnType<typeof session.sealForCloud>>;

  beforeEach(async () => {
    const old = await newPhone();
    const { data, recoveryCode } = await old.create('my dosa is crispy', 'Asha');
    code = recoveryCode;
    copy = await old.sealForCloud(data);
    session = await newPhone();
    expect(await session.hasVault()).toBe(false);
  });

  it('opens with the recovery code, and both secrets work there afterwards', async () => {
    const data = await session.adoptCloudVault(copy.keyring, copy.vault, code.toLowerCase(), 'recovery', 'new-phone');
    expect(data.owners[0].name).toBe('Asha');
    expect(data.meta.deviceId).toBe('new-phone');
    await session.lock();
    expect((await session.unlockWithRecovery(code)).owners[0].name).toBe('Asha');
    await session.lock();
    expect((await session.unlockWithPassphrase('my dosa is crispy')).owners[0].name).toBe('Asha');
  });

  it('opens with the passphrase', async () => {
    const data = await session.adoptCloudVault(copy.keyring, copy.vault, 'my dosa is crispy', 'passphrase', 'new-phone');
    expect(data.owners[0].name).toBe('Asha');
  });

  it('stores nothing when the code is wrong', async () => {
    const wrong = code.replace(/[0-9A-Z]/g, c => (c === '2' ? '3' : '2'));
    await expect(session.adoptCloudVault(copy.keyring, copy.vault, wrong, 'recovery', 'new-phone')).rejects.toMatchObject({ name: 'WrongSecretError' });
    expect(await session.hasVault()).toBe(false);
  });
});

it('after the recovery code, a new passphrase replaces the forgotten one and the code still works', async () => {
  const session = await newPhone();
  const { recoveryCode } = await session.create('forgotten passphrase', 'Asha');
  await session.lock();
  await expect(session.setPassphrase('brand new passphrase')).rejects.toThrow('Vault is locked');
  await session.unlockWithRecovery(recoveryCode);
  await session.setPassphrase('brand new passphrase');
  await session.lock();
  await expect(session.unlockWithPassphrase('forgotten passphrase')).rejects.toMatchObject({ name: 'WrongSecretError' });
  expect((await session.unlockWithPassphrase('brand new passphrase')).owners[0].name).toBe('Asha');
  await session.lock();
  expect((await session.unlockWithRecovery(recoveryCode)).owners[0].name).toBe('Asha');
});

it('changing the passphrase or the recovery code changes the keys id', async () => {
  const session = await newPhone();
  await session.create('first passphrase', 'Asha');
  const first = await session.keysId();
  await session.changePassphrase('first passphrase', 'second passphrase');
  const second = await session.keysId();
  await session.regenerateRecoveryCode();
  expect(new Set([first, second, await session.keysId()]).size).toBe(3);
});

it('a failed save does not stop the next one, and what it held is not lost', async () => {
  const session = await newPhone();
  const { data } = await session.create('my dosa is crispy', 'Asha');
  const storage = indexedDB;
  vi.stubGlobal('indexedDB', { open: () => { throw new Error('storage lost'); } });
  session.save({ ...data, owners: [{ ...data.owners[0], name: 'Asha Rao' }] });
  await expect(session.flush()).rejects.toThrow('storage lost');
  vi.stubGlobal('indexedDB', storage);
  await session.flush();
  await session.lock();
  expect((await session.unlockWithPassphrase('my dosa is crispy')).owners[0].name).toBe('Asha Rao');
});

it('storage that cannot be read is an error, not a phone without a vault', async () => {
  const session = await newPhone();
  vi.stubGlobal('indexedDB', { open: () => { throw new Error('storage lost'); } });
  await expect(session.hasVault()).rejects.toThrow('storage lost');
  expect(await session.hasPasskey()).toBe(false);
});
