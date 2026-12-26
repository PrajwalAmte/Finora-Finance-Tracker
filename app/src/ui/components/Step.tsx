import React from 'react';
import { TextField } from './kit';
import { cx } from '../format';
import { strength } from '../labels';

/** The full-page steps shown before the app itself: setting up, restoring, choosing a passphrase. */
export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-full flex flex-col px-6 max-w-md mx-auto animate-rise" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 32px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
    {children}
  </div>
);

export const StepTitle: React.FC<{ eyebrow?: string; title: string; body?: React.ReactNode }> = ({ eyebrow, title, body }) => (
  <>
    {eyebrow && <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary-600 dark:text-primary-300">{eyebrow}</div>}
    <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-[-0.02em] mt-1.5">{title}</h1>
    {body && <p className="text-neutral-500 dark:text-neutral-400 mt-2 text-sm leading-relaxed">{body}</p>}
  </>
);

export const PassphraseFields: React.FC<{ pass: string; onPass: (v: string) => void; confirm: string; onConfirm: (v: string) => void }> = ({ pass, onPass, confirm, onConfirm }) => {
  const st = strength(pass);
  return (
    <>
      <TextField label="Passphrase" type="password" value={pass} onChange={onPass} autoComplete="new-password" placeholder="e.g. my dosa is always crispy" />
      {pass && (
        <div>
          <div className="flex gap-1">{[0, 1, 2].map(i => <span key={i} className={cx('h-1.5 flex-1 rounded-full', i < st.score ? ['bg-error-500', 'bg-warning-500', 'bg-success-500'][st.score - 1] : 'bg-neutral-200 dark:bg-neutral-800')} />)}</div>
          <p className="text-xs mt-1 text-neutral-500">{pass.length < 8 ? 'At least 8 characters' : st.label}</p>
        </div>
      )}
      <TextField label="Type it again" type="password" value={confirm} onChange={onConfirm} autoComplete="new-password" error={confirm && confirm !== pass ? 'Does not match' : undefined} />
    </>
  );
};
