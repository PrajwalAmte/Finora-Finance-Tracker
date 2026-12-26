import { useSyncExternalStore } from 'react';

/**
 * The only place Finora talks to the network. Every request must say who it is for and what it
 * carries, and is listed on the "Where your data is" screen, so people can check the privacy
 * promise instead of taking it on trust. tools/privacy.test.ts fails if a request is made anywhere else.
 *
 * The list is kept in memory only and starts empty each time the app opens.
 */
export interface NetNote {
  /** Who the request is for, in plain words: "AMFI", "Yahoo Finance", "Google Drive". */
  to: string;
  why: string;
  /** What the request reveals. Shown to the user as is, so it has to be the whole truth. */
  sent: string;
}

export interface NetRecord extends NetNote {
  id: number;
  at: string;
  /** True when it goes through Finora's own website (AMFI and Yahoo refuse calls from browsers). */
  relayed: boolean;
  /** null while the request is running. */
  ok: boolean | null;
}

const KEEP = 100;
let records: NetRecord[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function publish(next: NetRecord[]) {
  records = next;
  listeners.forEach(l => l());
}

const base = () => (typeof location === 'undefined' ? 'http://localhost/' : location.href);

function begin(url: string, note: NetNote): (ok: boolean) => void {
  const here = new URL(base());
  const id = ++seq;
  publish([{ ...note, id, at: new Date().toISOString(), relayed: new URL(url, here).host === here.host, ok: null }, ...records].slice(0, KEEP));
  return ok => publish(records.map(r => (r.id === id ? { ...r, ok } : r)));
}

/** Newest first. */
export function networkLog(): NetRecord[] {
  return records;
}

export function useNetworkLog(): NetRecord[] {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, networkLog);
}

/** `fetch`, listed for the user. */
export async function request(url: string, note: NetNote, init?: RequestInit): Promise<Response> {
  const done = begin(url, note);
  try {
    const res = await fetch(url, init);
    done(res.ok);
    return res;
  } catch (e) {
    done(false);
    throw e;
  }
}

/** The answer as text. */
export async function getText(url: string, note: NetNote, init?: RequestInit): Promise<string> {
  const res = await request(url, note, init);
  if (!res.ok) throw new Error(`${note.to} answered ${res.status}`);
  return res.text();
}
