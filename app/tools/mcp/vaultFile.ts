import { readFile } from 'node:fs/promises';
import { decodeCloudFile } from '../../src/cloud/format';
import { decryptExport, decryptVault, importDataKey, unlockWithPassphrase, unlockWithRecovery } from '../../src/vault/crypto';
import { toCurrent } from '../../src/vault/migrate';
import type { VaultData } from '../../src/domain/types';

const DEVICE_ID = 'mcp-reader';

/**
 * Open a Finora file for reading: either an encrypted backup (.finora, or the first version's .enc) or
 * the single file kept in Google Drive / Dropbox (.finora-sync). Nothing is written back.
 * `secret` is the vault passphrase (or, for a cloud file, the recovery code).
 */
export async function openVaultBytes(bytes: Uint8Array, secret: string): Promise<VaultData> {
  if (bytes[0] === 0x7b /* "{" */) {
    const { file, vault } = decodeCloudFile(bytes);
    const raw = await unlockWithPassphrase(file.keyring, secret).catch(() => unlockWithRecovery(file.keyring, secret));
    const key = await importDataKey(raw);
    return toCurrent(JSON.parse(await decryptVault(key, vault)), DEVICE_ID);
  }
  const { json } = await decryptExport(new Uint8Array(bytes), secret);
  return toCurrent(JSON.parse(json), DEVICE_ID);
}

export async function readVaultFile(path: string, secret: string): Promise<VaultData> {
  return openVaultBytes(new Uint8Array(await readFile(path)), secret);
}
