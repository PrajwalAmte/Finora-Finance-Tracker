import React, { useEffect, useState } from 'react';
import { ChevronRight, Lock, UserX } from 'lucide-react';
import { providerLabel } from '../../cloud/providers';
import { deviceWord } from '../../platform/device';
import { useNetworkLog, type NetRecord } from '../../platform/net';
import { session } from '../../vault/session';
import { useCloud } from '../cloud';
import { cx } from '../format';
import { useVault } from '../vault';
import { List, Panel, Section } from './kit';

/** What stays on the device and what is never asked for. */
export const DataMap: React.FC = () => {
  const device = deviceWord();
  const rows = [
    { icon: Lock, tile: 'bg-success-100 text-success-700 dark:bg-success-400/15 dark:text-success-300', title: `Stays on this ${device}`, body: 'Your investments, loans, spending, family and passphrase. Encrypted before anything is saved.' },
    { icon: UserX, tile: 'bg-neutral-100 text-neutral-600 dark:bg-white/[0.07] dark:text-neutral-300', title: 'Never needed', body: 'Your phone number, email or bank login.' },
  ];
  return (
    <List>
      {rows.map(r => (
        <div key={r.title} className="flex items-start gap-3.5 px-4 py-3.5">
          <span className={cx('shrink-0 h-10 w-10 rounded-xl flex items-center justify-center', r.tile)}><r.icon size={18} /></span>
          <div>
            <div className="text-[15px] font-semibold">{r.title}</div>
            <div className="text-[13px] leading-snug text-neutral-500 dark:text-neutral-400 mt-0.5">{r.body}</div>
          </div>
        </div>
      ))}
    </List>
  );
};

/** Said next to a "Choose file" button, where the worry is. */
export const ReadHere: React.FC = () => (
  <p className="flex items-center justify-center gap-1.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">
    <Lock size={13} className="shrink-0 text-success-600 dark:text-success-400" /> Opened on this {deviceWord()}. The file is not uploaded.
  </p>
);

/** One line on Home saying where the data is right now. */
export const DataStatus: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const { connection } = useCloud();
  const { demo } = useVault();
  if (demo) return null;
  return (
    <button onClick={onClick} className="pressable -mt-2 flex items-center gap-1.5 text-left text-[13px] font-medium text-neutral-600 dark:text-neutral-300">
      <Lock size={14} className="shrink-0 text-success-600 dark:text-success-400" />
      <span>{connection ? `Encrypted here and in your ${providerLabel(connection.provider)}` : `Stored on this ${deviceWord()}, encrypted`}</span>
      <ChevronRight size={15} className="shrink-0 text-neutral-400" />
    </button>
  );
};

/** The vault file as it sits in storage, so "encrypted" is something you can see. */
const StoredVault: React.FC = () => {
  const [stored, setStored] = useState<{ bytes: Uint8Array; size: number } | null>(null);
  useEffect(() => {
    session.peekStored().then(setStored).catch(() => setStored(null));
  }, []);
  if (!stored) return null;
  const hex = [...stored.bytes].map(b => b.toString(16).padStart(2, '0'));
  return (
    <Section title="Your vault, as it is stored">
      <Panel className="p-4">
        <div aria-hidden className="font-mono text-[12px] leading-relaxed text-neutral-500 dark:text-neutral-400 break-words">{hex.join(' ')} …</div>
        <p className="text-[13px] leading-snug text-neutral-600 dark:text-neutral-300 mt-3">
          These are the first {hex.length} of {stored.size.toLocaleString('en-IN')} bytes in this browser’s storage. Without your passphrase or recovery code, this is all anyone can read, including us.
        </p>
      </Panel>
    </Section>
  );
};

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

const Request: React.FC<{ r: NetRecord }> = ({ r }) => (
  <div className="px-4 py-3">
    <div className="flex items-baseline justify-between gap-3">
      <div className="text-[14px] font-semibold">{r.why}</div>
      <div className="shrink-0 text-[12px] text-neutral-500 num">{r.ok === null ? 'now' : r.ok ? time(r.at) : 'failed'}</div>
    </div>
    <div className="text-[12.5px] leading-snug text-neutral-500 dark:text-neutral-400 mt-0.5">To {r.to}{r.relayed ? ', through Finora’s website' : ''}. Sent: {r.sent}</div>
  </div>
);

const RequestLog: React.FC = () => {
  const log = useNetworkLog();
  const [all, setAll] = useState(false);
  const shown = all ? log : log.slice(0, 5);
  return (
    <Section title="Sent since you opened Finora" action={log.length > 5 && <button className="text-[13px] font-semibold text-primary-600" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${log.length}`}</button>}>
      {log.length === 0 ? (
        <Panel className="p-4 text-[13px] text-neutral-600 dark:text-neutral-300">Nothing. When Finora does contact something, it is listed here with what was sent.</Panel>
      ) : (
        <List>{shown.map(r => <Request key={r.id} r={r} />)}</List>
      )}
    </Section>
  );
};

const Points: React.FC<{ items: string[] }> = ({ items }) => (
  <Panel className="p-4">
    <ul className="space-y-3 text-[13.5px] leading-relaxed text-neutral-700 dark:text-neutral-300 list-disc pl-4 marker:text-neutral-400">
      {items.map(i => <li key={i}>{i}</li>)}
    </ul>
  </Panel>
);

/** Everything about where data goes, how to check it, and what it does not protect against. */
export const PrivacyFacts: React.FC = () => {
  const { phase, demo } = useVault();
  const device = deviceWord();
  const atDesk = device === 'device';
  return (
    <>
      <DataMap />
      {phase === 'unlocked' && !demo && <StoredVault />}
      <RequestLog />
      <Section title="Check it yourself">
        <Points items={[
          `${atDesk ? 'Disconnect from the internet' : 'Turn on airplane mode'} and keep using Finora. Only price updates and cloud sync stop.`,
          'Your browser lets Finora connect only to its own website, Google and Dropbox. It blocks everywhere else.',
          ...(atDesk ? ['Open your browser’s developer tools, choose Network and use the app. Apart from Finora’s own files, you will see only the requests listed above.'] : []),
        ]} />
      </Section>
      <Section title="What you should know">
        <Points items={[
          'We cannot reset your passphrase or recover your data, because we never have them. Keep your recovery code and a recent backup.',
          'Finora asks for share prices in fixed groups of ten or more, so a request does not show which ones are yours. Its list covers shares and ETFs on NSE. Anything else cannot be hidden this way, and the list above names it.',
          'Price lookups pass through Finora’s website. It stores nothing, but the company that hosts it may log the time and your IP address.',
          'Excel, CSV and PDF exports are ordinary files. Anyone who gets one can open it, unless you put a password on the PDF.',
          `Someone holding this ${device} while Finora is unlocked sees what you see. It locks itself after you leave; you can set how soon in Settings.`,
        ]} />
      </Section>
      <a href="privacy.html" className="inline-block px-1 text-[13px] font-semibold text-primary-600">Read the full privacy policy</a>
    </>
  );
};
