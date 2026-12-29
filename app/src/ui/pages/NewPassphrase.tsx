import type React from 'react';
import { useState } from 'react';
import { Button } from '../components/Button';
import { PassphraseFields, Shell, StepTitle } from '../components/Step';
import { session } from '../../vault/session';
import { syncKeys } from '../cloud';
import { toast } from '../toast';
import { useVault } from '../vault';

/** Shown after every unlock with the recovery code, because that person has no passphrase to use next time. */
export const NewPassphrase: React.FC = () => {
  const { enter } = useVault();
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await session.setPassphrase(pass);
      void syncKeys();
      toast.success('New passphrase saved');
      enter();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Shell>
      <StepTitle eyebrow="Vault open" title="Choose a new passphrase" body="It replaces the old one, so you will not need the recovery code next time. The code keeps working, so keep it safe." />
      <form id="new-passphrase" className="mt-6 space-y-4 flex-1" onSubmit={e => { e.preventDefault(); void save(); }}>
        <PassphraseFields pass={pass} onPass={setPass} confirm={confirm} onConfirm={setConfirm} />
      </form>
      <div className="space-y-3">
        <Button type="submit" form="new-passphrase" size="lg" fullWidth disabled={pass.length < 8 || pass !== confirm} isLoading={busy}>Save passphrase</Button>
        <Button variant="ghost" fullWidth disabled={busy} onClick={enter}>Not now</Button>
      </div>
    </Shell>
  );
};
