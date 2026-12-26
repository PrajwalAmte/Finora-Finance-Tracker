import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileSpreadsheet, HardDriveDownload, HeartHandshake, KeyRound, LayoutGrid, Lock, ShieldCheck, Trash2, Users } from 'lucide-react';
import { Button } from '../components/Button';
import { List, Panel, Row, Screen, Section, SelectField, Sheet, TextField, Toggle } from '../components/kit';
import { useData, usePositions, useStore, useVault } from '../vault';
import { live, touch } from '../../domain/records';
import type { Owner } from '../../domain/types';
import { session } from '../../vault/session';
import { PasskeyCancelled, passkeySupport } from '../../platform/passkey';
import { deviceWord, shareFile, storageStatus } from '../../platform/device';
import { useInstallPrompt } from '../install';
import { CloudSyncSection } from '../components/CloudSync';
import { syncKeys } from '../cloud';
import { ListEditor } from '../components/ListEditor';
import { OwnerSheet } from '../components/OwnerSheet';
import { emergencyPdf, excelReport } from '../../reports/reports';
import { setSettings } from '../actions';
import { applyTheme } from '../theme';
import { toast } from '../toast';
import { RELATION_LABEL, strength } from '../labels';
import { stampDate, today } from '../../domain/dates';
import { day } from '../format';
import { useOpenParam } from '../openParam';

export default function SettingsPage() {
  const data = useData();
  const store = useStore();
  const positions = usePositions();
  const { lock, reset, demo } = useVault();
  const navigate = useNavigate();
  const s = data.settings;
  const [owner, setOwner] = useState<{ owner?: Owner } | null>(null);
  const [passSheet, setPassSheet] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [editor, setEditor] = useState<'categories' | 'income' | 'methods' | null>(null);
  const [emergency, setEmergency] = useState(false);
  const [notes, setNotes] = useState(s.emergencyNotes ?? '');
  const [pdfPass, setPdfPass] = useState('');
  const [erase, setErase] = useState(false);
  const [eraseText, setEraseText] = useState('');
  const [storage, setStorage] = useState<{ persisted: boolean; usage?: number } | null>(null);
  useOpenParam(what => {
    if (what === 'family') setOwner({});
    else if (what === 'emergency') setEmergency(true);
    else document.getElementById(`settings-${what}`)?.scrollIntoView({ block: 'center' });
  });
  const install = useInstallPrompt();
  useEffect(() => { void storageStatus().then(setStorage); }, []);

  // Kept per device, not in synced settings.
  const [passkey, setPasskey] = useState<{ supported: boolean; on: boolean }>({ supported: false, on: false });
  useEffect(() => {
    Promise.all([passkeySupport(), session.hasPasskey()]).then(([supported, on]) => setPasskey({ supported: supported || on, on }));
  }, []);
  const togglePasskey = async (on: boolean) => {
    try {
      if (on) {
        await session.enablePasskey();
        toast.success('Face ID / fingerprint unlock is on for this device');
      } else {
        await session.disablePasskey();
        toast.info('Turned off. You can delete the "Finora" passkey from your password manager too.');
      }
      setPasskey(p => ({ ...p, on }));
    } catch (e) {
      if (!(e instanceof PasskeyCancelled)) toast.error((e as Error).message);
    }
  };

  const changePass = async () => {
    try {
      await session.changePassphrase(current, next);
      void syncKeys();
      toast.success('Passphrase changed');
      setPassSheet(false); setCurrent(''); setNext('');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const newRecoveryCode = async () => {
    setNewCode(await session.regenerateRecoveryCode());
    void syncKeys();
  };

  const exportExcel = async () => {
    await shareFile(`finora-${today()}.xlsx`, excelReport(data, positions), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Finora report');
  };

  const exportEmergency = async () => {
    setSettings(store, { emergencyNotes: notes });
    const pdf = await emergencyPdf({ ...data, settings: { ...data.settings, emergencyNotes: notes } }, positions, pdfPass || undefined);
    await shareFile(`family-emergency-file-${today()}.pdf`, pdf, 'application/pdf', 'Family emergency file');
  };

  return (
    <Screen title="Settings" back>
      <List>
        <Row icon={<ShieldCheck size={18} />} title="Where your data is" subtitle="What stays and what is sent" onClick={() => navigate('/privacy')} chevron />
        <Row icon={<LayoutGrid size={18} />} title="Everything Finora can do" onClick={() => navigate('/features')} chevron />
      </List>

      <Section title="Family">
        <List>
          {live(data.owners).map(o => <Row key={o.id} icon={<Users size={18} />} title={o.name} subtitle={RELATION_LABEL[o.relation]} onClick={() => setOwner({ owner: o })} chevron />)}
          <Row title={<span className="text-primary-600">Add family member</span>} onClick={() => setOwner({})} />
        </List>
      </Section>

      {demo && (
        <Panel className="p-4 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          Your own vault also has a passphrase, Face ID or fingerprint unlock, a recovery code, auto-lock and encrypted backups. They are not part of the sample, because nothing here is saved.
        </Panel>
      )}

      {!demo && <Section title="Security">
        <List>
          {passkey.supported && (
            <Toggle checked={passkey.on} onChange={togglePasskey} label="Unlock with Face ID or fingerprint"
              description="Saves a passkey in your password manager. Your passphrase keeps working." />
          )}
          <div className="px-4 py-3">
            <SelectField label="Lock automatically" value={String(s.autoLockMinutes)} onChange={v => setSettings(store, { autoLockMinutes: Number(v) })}
              options={[{ value: '0', label: 'Immediately when I leave' }, { value: '1', label: 'After 1 minute' }, { value: '2', label: 'After 2 minutes' }, { value: '5', label: 'After 5 minutes' }, { value: '15', label: 'After 15 minutes' }]} />
          </div>
          <Row icon={<KeyRound size={18} />} title="Change passphrase" onClick={() => setPassSheet(true)} chevron />
          <Row icon={<ShieldCheck size={18} />} title="New recovery code" subtitle="The old code stops working" onClick={newRecoveryCode} chevron />
          <Row icon={<Lock size={18} />} title="Lock now" onClick={lock} />
        </List>
      </Section>}

      {!demo && <div id="settings-cloud"><CloudSyncSection /></div>}

      <div id="settings-data"><Section title="Your data">
        <List>
          <Row icon={<HardDriveDownload size={18} />} title="Backup file" subtitle={s.lastExportAt ? `Last saved ${day(stampDate(s.lastExportAt))}` : 'Not saved yet'} onClick={() => navigate('/settings/backup')} chevron />
          <Row icon={<FileSpreadsheet size={18} />} title="Export to Excel" subtitle="Holdings, transactions, spending and loans" onClick={exportExcel} chevron />
          <Row icon={<HeartHandshake size={18} />} title="Family emergency file" subtitle="Every folio, loan and nominee in one PDF" onClick={() => setEmergency(true)} chevron />
        </List>
      </Section></div>

      <Section title="Spending">
        <List>
          <Row title="Expense categories" subtitle={`${s.categories.length} categories`} onClick={() => setEditor('categories')} chevron />
          <Row title="Income categories" onClick={() => setEditor('income')} chevron />
          <Row title="Payment methods" onClick={() => setEditor('methods')} chevron />
          <Row title="Forget learned categories" subtitle={`${live(data.merchantRules).length} shops and payees remembered`} onClick={() => {
            store.update(d => ({ ...d, merchantRules: d.merchantRules.map(r => (r.deletedAt ? r : touch(r, { deletedAt: new Date().toISOString() }))) }), 'Forgot merchants');
            toast.info('Learned categories forgotten', { label: 'Undo', onClick: () => store.undo() });
          }} />
        </List>
      </Section>

      <Section title="App">
        <List>
          <div className="px-4 py-3">
            <SelectField label="Theme" value={s.theme} onChange={v => { setSettings(store, { theme: v as typeof s.theme }); applyTheme(v as typeof s.theme); }}
              options={[{ value: 'system', label: `Same as this ${deviceWord()}` }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          </div>
          {install && <Row icon={<HardDriveDownload size={18} />} title="Install Finora as an app" subtitle="Opens in its own window and works offline" onClick={() => install()} chevron />}
          {storage && (
            <Row title="Browser storage" subtitle={storage.persisted ? 'Protected from automatic clearing' : 'The browser may clear it. Keep a backup'}
              trailing={storage.usage ? `${(storage.usage / 1e6).toFixed(1)} MB` : undefined} />
          )}
        </List>
      </Section>

      {!demo && <Button variant="ghost" className="text-error-600" fullWidth iconLeft={<Trash2 size={18} />} onClick={() => setErase(true)}>Erase vault from this {deviceWord()}</Button>}
      <p className="text-center text-[11px] text-neutral-400 dark:text-neutral-500 num">Finora build {__BUILD_ID__}</p>

      <OwnerSheet open={!!owner} onClose={() => setOwner(null)} owner={owner?.owner} />
      <ListEditor open={editor === 'categories'} onClose={() => setEditor(null)} title="Expense categories" items={s.categories} onSave={v => setSettings(store, { categories: v })} />
      <ListEditor open={editor === 'income'} onClose={() => setEditor(null)} title="Income categories" items={s.incomeCategories} onSave={v => setSettings(store, { incomeCategories: v })} />
      <ListEditor open={editor === 'methods'} onClose={() => setEditor(null)} title="Payment methods" items={s.paymentMethods} onSave={v => setSettings(store, { paymentMethods: v })} />

      <Sheet open={passSheet} onClose={() => setPassSheet(false)} title="Change passphrase" footer={<Button size="lg" fullWidth disabled={!current || next.length < 8} onClick={changePass}>Change</Button>}>
        <TextField label="Current passphrase" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <TextField label="New passphrase" type="password" value={next} onChange={setNext} autoComplete="new-password" hint={next ? strength(next).label : 'At least 8 characters'} />
        <p className="text-xs text-neutral-500">Your recovery code keeps working. Backup files keep the passphrase you gave them.</p>
      </Sheet>

      <Sheet open={!!newCode} onClose={() => setNewCode(null)} title="Your new recovery code">
        <p className="text-sm text-neutral-500">Write it down now. It is shown once, and the old code no longer works.</p>
        <div className="grid grid-cols-3 gap-2 font-mono text-center">{newCode?.split('-').map((g, i) => <span key={i} className="py-2 rounded-lg bg-neutral-100 dark:bg-neutral-800">{g}</span>)}</div>
      </Sheet>

      <Sheet open={emergency} onClose={() => setEmergency(false)} title="Family emergency file" footer={<Button size="lg" fullWidth onClick={exportEmergency}>Create PDF</Button>}>
        <p className="text-sm text-neutral-500">One PDF of every investment, loan, SIP and regular payment, for the people who would need it. Add a nominee on each investment.</p>
        <label className="block text-sm font-medium">Notes for your family
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={5} placeholder="Where documents are kept, who your CA is, insurance policies, locker details…" className="mt-1 block w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-[16px]" />
        </label>
        <TextField label="PDF password (recommended)" type="password" value={pdfPass} onChange={setPdfPass} hint="Tell your family this password separately." />
      </Sheet>

      <Sheet open={erase} onClose={() => setErase(false)} title="Erase vault" footer={<Button variant="danger" size="lg" fullWidth disabled={eraseText !== 'ERASE'} onClick={reset}>Erase everything</Button>}>
        <p className="text-sm">This permanently deletes all Finora data on this {deviceWord()}. Only a backup can bring it back.</p>
        <TextField label="Type ERASE to confirm" value={eraseText} onChange={setEraseText} autoCapitalize="characters" />
      </Sheet>
    </Screen>
  );
}
