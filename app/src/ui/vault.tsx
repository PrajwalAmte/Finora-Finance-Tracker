import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { catchUp, type CatchUpReport } from '../domain/catchUp';
import { today } from '../domain/dates';
import { computePositions, type Position } from '../domain/portfolio';
import { snapshotFor } from '../domain/networth';
import { upsertMany } from '../domain/records';
import type { VaultData } from '../domain/types';
import { onAppState, requestPersistentStorage } from '../platform/device';
import { attachCloud, detachCloud, handleOAuthReturn } from './cloud';
import { session, type SecretKind } from '../vault/session';
import { VaultStore } from '../vault/store';
import { applyTheme } from './theme';
import { toast } from './toast';

/** `blocked`: storage cannot be read. `recovered`: opened with the recovery code, and not yet asked for a new passphrase. */
type Phase = 'loading' | 'blocked' | 'new' | 'locked' | 'recovered' | 'unlocked';

interface VaultContextValue {
  phase: Phase;
  store: VaultStore | null;
  /** Looking around with sample data: everything works, nothing is saved, no vault exists. */
  demo: boolean;
  openDemo: () => Promise<void>;
  /** Drop the sample. `start` goes straight to creating a vault instead of the welcome screen. */
  leaveDemo: (start?: boolean) => void;
  /** The person tapped "Create my vault" inside the sample. */
  readyToStart: boolean;
  open: (data: VaultData, openedWith?: SecretKind) => void;
  /** Go on to the app after `recovered`. */
  enter: () => void;
  lock: () => Promise<void>;
  reset: () => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

function describe(report: CatchUpReport): string | null {
  const parts: string[] = [];
  if (report.emisApplied) parts.push(`${report.emisApplied} EMI${report.emisApplied > 1 ? 's' : ''} applied`);
  if (report.sipInstallments) parts.push(`${report.sipInstallments} SIP installment${report.sipInstallments > 1 ? 's' : ''} recorded`);
  if (report.loansClosed.length) parts.push(`${report.loansClosed.join(', ')} fully repaid 🎉`);
  return parts.length ? `${parts.join(' · ')} since you were last here` : null;
}

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [store, setStore] = useState<VaultStore | null>(null);
  const [demo, setDemo] = useState(false);
  const [readyToStart, setReadyToStart] = useState(false);
  const demoRef = useRef(false);
  demoRef.current = demo;
  const backgroundAt = useRef<number | null>(null);
  const storeRef = useRef<VaultStore | null>(null);
  storeRef.current = store;

  useEffect(() => {
    applyTheme('dark');
    session.onSaveError = e => toast.error(`Could not save: ${(e as Error).message}`);
    session.hasVault().then(has => setPhase(has ? 'locked' : 'new'), () => setPhase('blocked'));
    // Coming back from Google/Dropbox sign-in: finish it now; the link is saved once the vault opens.
    void handleOAuthReturn();
  }, []);

  const open = useCallback((data: VaultData, openedWith?: SecretKind) => {
    const result = catchUp(data);
    const s = new VaultStore(result.data, d => session.save(d));
    if (result.changed) session.save(result.data);
    setStore(s);
    setReadyToStart(false);
    setPhase(openedWith === 'recovery' ? 'recovered' : 'unlocked');
    applyTheme(result.data.settings.theme);
    void requestPersistentStorage();
    void attachCloud(s);
    const msg = describe(result.report);
    if (msg) setTimeout(() => toast.info(msg), 600);
  }, []);

  const enter = useCallback(() => setPhase('unlocked'), []);

  const openDemo = useCallback(async () => {
    const { sampleVault } = await import('../demo/sample');
    window.history.replaceState(null, '', '#/');
    // No persist callback or cloud: the sample lives in memory and dies with it.
    setStore(new VaultStore(sampleVault(), () => {}));
    setDemo(true);
    setPhase('unlocked');
  }, []);

  const leaveDemo = useCallback((start = false) => {
    window.history.replaceState(null, '', '#/');
    setStore(null);
    setDemo(false);
    setReadyToStart(start);
    setPhase('new');
    applyTheme('dark');
  }, []);

  const lock = useCallback(async () => {
    if (demoRef.current) return leaveDemo();
    detachCloud();
    await session.lock();
    setStore(null);
    setPhase('locked');
    applyTheme('dark');
  }, [leaveDemo]);

  const reset = useCallback(async () => {
    if (demoRef.current) return leaveDemo();
    detachCloud();
    await session.erase();
    window.history.replaceState(null, '', '#/');
    setStore(null);
    setPhase('new');
  }, [leaveDemo]);

  // Auto-lock after N minutes in the background, and save before the OS can suspend us.
  useEffect(() => {
    return onAppState(active => {
      if (demoRef.current) return;
      const s = storeRef.current;
      if (!active) {
        backgroundAt.current = Date.now();
        if (s) {
          // Keep today's snapshot current with whatever changed while the app was open.
          const d = s.get();
          s.replace({ ...d, snapshots: upsertMany(d.snapshots, [snapshotFor(d, today())]) });
        }
        session.flush().catch(() => {});
        return;
      }
      const away = backgroundAt.current ? Date.now() - backgroundAt.current : 0;
      backgroundAt.current = null;
      if (!s) return;
      const minutes = s.get().settings.autoLockMinutes;
      if (minutes >= 0 && away > minutes * 60_000) {
        void lock();
        return;
      }
      // A new day while the app sat open: run the catch-up again.
      if (s.get().meta.lastCatchUpDate !== today()) {
        const result = catchUp(s.get());
        if (result.changed) s.replace(result.data);
      }
    });
  }, [lock]);

  const value = useMemo(() => ({ phase, store, demo, openDemo, leaveDemo, readyToStart, open, enter, lock, reset }), [phase, store, demo, openDemo, leaveDemo, readyToStart, open, enter, lock, reset]);
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
};

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault outside VaultProvider');
  return ctx;
}

export function useStore(): VaultStore {
  const { store } = useVault();
  if (!store) throw new Error('Vault is locked');
  return store;
}

export function useData(): VaultData {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.get);
}

let memo: { holdings: unknown; txns: unknown; day: string; positions: Position[] } | null = null;

/** Positions are recomputed only when holdings or transactions change. */
export function usePositions(): Position[] {
  const data = useData();
  const d = today();
  if (!memo || memo.holdings !== data.holdings || memo.txns !== data.txns || memo.day !== d) {
    memo = { holdings: data.holdings, txns: data.txns, day: d, positions: computePositions(data) };
  }
  return memo.positions;
}
