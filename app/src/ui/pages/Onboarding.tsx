import React, { useState } from 'react';
import { Cloud, Copy, FileUp, KeyRound } from 'lucide-react';
import { Button } from '../components/Button';
import { List, Row, TextField } from '../components/kit';
import { InstallGate } from './InstallGate';
import { Welcome } from './Welcome';
import { session } from '../../vault/session';
import { deviceWord, pickFile } from '../../platform/device';
import { newId } from '../../domain/records';
import type { VaultData } from '../../domain/types';
import { useVault } from '../vault';
import { toast } from '../toast';
import { cx, day } from '../format';
import { WrongSecretError } from '../../vault/crypto';
import { strength } from '../labels';
import { adoptFromCloud, cancelRestore, connectCloud, useCloud } from '../cloud';
import { providerLabel, providers } from '../../cloud/providers';
import { stampDate } from '../../domain/dates';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-full flex flex-col px-6 max-w-md mx-auto animate-rise" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 32px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
    {children}
  </div>
);

const StepTitle: React.FC<{ eyebrow?: string; title: string; body?: React.ReactNode }> = ({ eyebrow, title, body }) => (
  <>
    {eyebrow && <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary-600 dark:text-primary-300">{eyebrow}</div>}
    <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-[-0.02em] mt-1.5">{title}</h1>
    {body && <p className="text-neutral-500 dark:text-neutral-400 mt-2 text-sm leading-relaxed">{body}</p>}
  </>
);

type Step = 'welcome' | 'install' | 'existing' | 'passphrase' | 'recovery' | 'import';

/** Setting up a new device from the encrypted copy in Google Drive or Dropbox. */
const CloudRestore: React.FC<{ onCreateNew: () => void }> = ({ onCreateNew }) => {
  const { open } = useVault();
  const cloud = useCloud();
  const r = cloud.restore!;
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const where = `${providerLabel(r.provider)} (${r.account})`;

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      open(await adoptFromCloud(pass, newId()));
    } catch (e) {
      setError(e instanceof WrongSecretError ? 'That passphrase does not open this vault' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <div className="flex-1">
        <div className="h-14 w-14 rounded-2xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300 flex items-center justify-center mb-6"><Cloud size={26} /></div>
        {r.checking ? (
          <StepTitle eyebrow="Cloud sync" title="Looking for your vault…" body={`Checking ${where}.`} />
        ) : r.error ? (
          <StepTitle eyebrow="Cloud sync" title="Could not reach your cloud" body={r.error} />
        ) : r.file ? (
          <>
            <StepTitle eyebrow="Cloud sync" title="Found your vault" body={<>In {where}, last saved {day(stampDate(r.file.updatedAt))}. Enter its passphrase to open it on this device.</>} />
            <form className="mt-6 space-y-4" onSubmit={e => { e.preventDefault(); unlock(); }}>
              <TextField label="Passphrase" type="password" value={pass} onChange={setPass} autoFocus autoComplete="current-password" error={error} />
              <Button type="submit" size="lg" fullWidth disabled={!pass} isLoading={busy}>Open vault</Button>
            </form>
          </>
        ) : (
          <StepTitle eyebrow="Cloud sync" title="No vault there yet" body={`${where} has no Finora vault. Create one now and it will be saved there automatically.`} />
        )}
      </div>
      {!r.checking && (
        <div className="space-y-2">
          {!r.file && <Button size="lg" fullWidth onClick={onCreateNew}>Create a new vault</Button>}
          <Button variant="ghost" fullWidth onClick={() => cancelRestore()}>Back</Button>
        </div>
      )}
    </Shell>
  );
};

/**
 * `mustInstall`: Safari on iPhone/iPad, where a vault may only be created once Finora is on the Home
 * Screen (see InstallGate). The sample stores nothing, so it works there too.
 */
export const Onboarding: React.FC<{ mustInstall?: boolean }> = ({ mustInstall }) => {
  const { open, readyToStart } = useVault();
  const [step, setStep] = useState<Step>(!readyToStart ? 'welcome' : mustInstall ? 'install' : 'passphrase');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [confirmTail, setConfirmTail] = useState('');
  const [data, setData] = useState<VaultData | null>(null);
  const [initial, setInitial] = useState<VaultData | undefined>();
  const [importFile, setImportFile] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [importPass, setImportPass] = useState('');

  const cloud = useCloud();

  const st = strength(pass);
  const canCreate = pass.length >= 8 && pass === confirm && !busy;

  const create = async () => {
    setBusy(true);
    try {
      const res = await session.create(pass, name.trim() || 'Me', initial);
      setData(res.data);
      setRecovery(res.recoveryCode);
      setStep('recovery');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const readImport = async () => {
    if (!importFile) return;
    setBusy(true);
    try {
      const res = await session.readImport(importFile, importPass, newId());
      setInitial(res.data);
      setName(res.data.owners.find(o => o.relation === 'SELF')?.name ?? '');
      toast.success(res.format === 'v1' ? 'Old Finora file opened and upgraded' : 'Backup opened');
      setStep('passphrase');
    } catch (e) {
      toast.error(e instanceof WrongSecretError ? 'Wrong passphrase for this file' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'install' || (mustInstall && cloud.restore)) {
    return <InstallGate onBack={() => { cancelRestore(); setStep('welcome'); }} />;
  }

  if (cloud.restore && step === 'welcome') {
    return <CloudRestore onCreateNew={() => setStep('passphrase')} />;
  }

  if (step === 'welcome') {
    return <Welcome onStart={() => setStep(mustInstall ? 'install' : 'passphrase')} onExisting={() => setStep(mustInstall ? 'install' : 'existing')} />;
  }

  if (step === 'existing') {
    return (
      <Shell>
        <StepTitle title="Open your vault" body="You will need the passphrase you chose for it." />
        <div className="mt-6 flex-1">
          <List>
            {providers().map(p => (
              <Row key={p.id} icon={<Cloud size={18} />} title={`From ${p.label}`} subtitle="The copy Cloud sync saved there" onClick={() => connectCloud(p.id, 'restore')} chevron />
            ))}
            <Row icon={<FileUp size={18} />} title="From a backup file" subtitle="The .finora file you saved" onClick={() => setStep('import')} chevron />
          </List>
        </div>
        <Button variant="ghost" fullWidth onClick={() => setStep('welcome')}>Back</Button>
      </Shell>
    );
  }

  if (step === 'import') {
    return (
      <Shell>
        <StepTitle eyebrow="Restore" title="Open a backup" body={<>A <b>.finora</b> file, or an <b>.enc</b> file from the first version of Finora.</>} />
        <div className="mt-6 space-y-4 flex-1">
          <Button variant="outline" fullWidth iconLeft={<FileUp size={18} />} onClick={async () => {
            const f = await pickFile(['*/*']);
            if (f) { setImportFile(f.bytes); toast.info(`Selected ${f.name}`); }
          }}>{importFile ? 'Choose a different file' : 'Choose file'}</Button>
          <TextField label="Passphrase used for that file" type="password" value={importPass} onChange={setImportPass} autoComplete="off" />
        </div>
        <div className="space-y-3">
          <Button size="lg" fullWidth disabled={!importFile || !importPass} isLoading={busy} onClick={readImport}>Open backup</Button>
          <Button variant="ghost" fullWidth onClick={() => setStep('existing')}>Back</Button>
        </div>
      </Shell>
    );
  }

  if (step === 'passphrase') {
    return (
      <Shell>
        <StepTitle eyebrow="Step 1 of 2" title={initial ? `Protect this ${deviceWord()}’s copy` : 'Choose a passphrase'} body={`It encrypts everything you add and never leaves this ${deviceWord()}. A short sentence works well.`} />
        <div className="mt-6 space-y-4 flex-1">
          {!initial && <TextField label="Your name" value={name} onChange={setName} placeholder="Optional" hint="Shown on your Home screen." autoComplete="given-name" />}
          <TextField label="Passphrase" type="password" value={pass} onChange={setPass} autoComplete="new-password" placeholder="e.g. my dosa is always crispy" />
          {pass && (
            <div>
              <div className="flex gap-1">{[0, 1, 2].map(i => <span key={i} className={cx('h-1.5 flex-1 rounded-full', i < st.score ? ['bg-error-500', 'bg-warning-500', 'bg-success-500'][st.score - 1] : 'bg-neutral-200 dark:bg-neutral-800')} />)}</div>
              <p className="text-xs mt-1 text-neutral-500">{pass.length < 8 ? 'At least 8 characters' : st.label}</p>
            </div>
          )}
          <TextField label="Type it again" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={confirm && confirm !== pass ? 'Does not match' : undefined} />
        </div>
        <div className="space-y-3">
          <Button size="lg" fullWidth disabled={!canCreate} isLoading={busy} onClick={create}>Continue</Button>
          <Button variant="ghost" fullWidth onClick={() => { setInitial(undefined); setStep('welcome'); }}>Back</Button>
        </div>
      </Shell>
    );
  }

  const groups = recovery.split('-');
  const tail = groups[groups.length - 1];
  return (
    <Shell>
      <div className="h-12 w-12 rounded-2xl bg-primary-100 text-primary-700 dark:bg-primary-400/15 dark:text-primary-200 flex items-center justify-center mb-5"><KeyRound /></div>
      <StepTitle eyebrow="Step 2 of 2" title="Your recovery code" body="If you forget your passphrase, this code is the only way back in. Write it on paper. It is shown once, and we never have it." />
      <div className="mt-6 grid grid-cols-3 gap-2 font-mono text-[15px] font-semibold text-center select-all">
        {groups.map((g, i) => <span key={i} className="surface py-2.5 rounded-xl tracking-[0.08em] animate-rise" style={{ animationDelay: `${i * 25}ms` }}>{g}</span>)}
      </div>
      <button className="mt-3 text-sm text-primary-600 inline-flex items-center gap-1" onClick={() => navigator.clipboard?.writeText(recovery).then(() => toast.info('Copied. Paste it somewhere safe, then clear your clipboard.'))}>
        <Copy size={14} /> Copy
      </button>
      <div className="mt-6 flex-1">
        <TextField label={`To confirm, type the last group (${groups.length})`} value={confirmTail} onChange={v => setConfirmTail(v.toUpperCase())} autoCapitalize="characters" autoComplete="off" />
      </div>
      <Button size="lg" fullWidth disabled={confirmTail.replace(/\s/g, '') !== tail} onClick={() => data && open(data)}>I’ve saved it</Button>
    </Shell>
  );
};
