import React, { useEffect, useState } from 'react';
import { Button } from './Button';
import { SelectField, Sheet, TextField } from './kit';
import { create, live, touch } from '../../domain/records';
import type { Owner } from '../../domain/types';
import { SELF_OWNER_ID } from '../../vault/schema';
import { removeWithUndo } from '../actions';
import { RELATION_LABEL } from '../labels';
import { useData, useStore } from '../vault';

const RELATIONS: Owner['relation'][] = ['SPOUSE', 'PARENT', 'CHILD', 'OTHER'];

/** Add or edit a family member. */
export const OwnerSheet: React.FC<{ open: boolean; onClose: () => void; owner?: Owner }> = ({ open, onClose, owner }) => {
  const store = useStore();
  const data = useData();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState<Owner['relation']>('SPOUSE');
  useEffect(() => { if (open) { setName(owner?.name ?? ''); setRelation(owner?.relation ?? 'SPOUSE'); } }, [open, owner]);
  const inUse = owner && (live(data.holdings).some(h => h.ownerId === owner.id) || live(data.loans).some(l => l.ownerId === owner.id));
  const submit = () => {
    store.update(d => ({ ...d, owners: owner ? d.owners.map(o => (o.id === owner.id ? touch(o, { name: name.trim(), relation }) : o)) : [...d.owners, create<Owner>({ name: name.trim(), relation })] }));
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={owner ? 'Edit member' : 'Add family member'} footer={<div className="flex gap-2">
      {owner && owner.id !== SELF_OWNER_ID && <Button variant="ghost" className="text-error-600" disabled={!!inUse} onClick={() => { removeWithUndo(store, 'owners', owner.id, `${owner.name} removed`); onClose(); }}>Remove</Button>}
      <Button size="lg" className="flex-1" disabled={!name.trim()} onClick={submit}>Save</Button>
    </div>}>
      <TextField label="Name" value={name} onChange={setName} autoFocus />
      {owner?.id !== SELF_OWNER_ID && <SelectField label="Relation" value={relation} onChange={v => setRelation(v as Owner['relation'])} options={RELATIONS.map(r => ({ value: r, label: RELATION_LABEL[r] }))} />}
      {inUse && <p className="text-xs text-neutral-500">Move or delete their holdings and loans before removing them.</p>}
      <p className="text-xs text-neutral-500">When you import their statement, choose their name. Their investments stay separate, and Family shows everyone’s together.</p>
    </Sheet>
  );
};
