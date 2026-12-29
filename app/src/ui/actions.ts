import { nowStamp } from '../domain/dates';
import { remove } from '../domain/records';
import type { Base, CollectionName, Settings, VaultData } from '../domain/types';
import type { VaultStore } from '../vault/store';
import { toast } from './toast';

export function patchSettings(settings: Settings, changes: Partial<Settings>): Settings {
  return { ...settings, ...changes, updatedAt: nowStamp() };
}

/** Delete with an undo snackbar instead of a confirmation dialog. */
export function removeWithUndo<K extends CollectionName>(store: VaultStore, name: K, id: string, label: string, also?: (d: VaultData) => VaultData): void {
  store.update(d => {
    const next = { ...d, [name]: remove(d[name] as Base[], id) };
    return also ? also(next) : next;
  }, label);
  toast.info(label, { label: 'Undo', onClick: () => store.undo() });
}

export function setSettings(store: VaultStore, changes: Partial<Settings>): void {
  store.update(d => ({ ...d, settings: patchSettings(d.settings, changes) }));
}
