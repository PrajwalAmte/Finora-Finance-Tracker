import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '../components/Button';
import { FeatureList, FeatureRow } from '../components/FeatureList';
import { List, Section, Sheet } from '../components/kit';
import { Logo } from '../components/Logo';
import { DataMap, PrivacyFacts } from '../components/Privacy';
import { deviceWord } from '../../platform/device';
import { features } from '../features';
import { toast } from '../toast';
import { useVault } from '../vault';

/** The features that say the most about Finora, shown before anything is asked. */
const HIGHLIGHTS = ['import', 'gains', 'quick-add', 'prepay', 'safe', 'emergency'];

/**
 * First screen. People should be able to see where their data goes and try the whole app before
 * they are asked for anything, so the sample comes first and needs no details.
 */
export const Welcome: React.FC<{ onStart: () => void; onExisting: () => void }> = ({ onStart, onExisting }) => {
  const { openDemo } = useVault();
  const [sheet, setSheet] = useState<'privacy' | 'features' | null>(null);
  const [opening, setOpening] = useState(false);
  const device = deviceWord();
  const all = features();

  const look = async () => {
    setOpening(true);
    try {
      await openDemo();
    } catch {
      setOpening(false);
      toast.error('Could not open the sample. Check your connection and try again.');
    }
  };

  return (
    <div className="min-h-full flex flex-col max-w-md mx-auto">
      <div className="flex-1 px-6 pb-8 space-y-8 animate-rise" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 40px)' }}>
        <div>
          <Logo size={56} />
          <h1 className="font-display text-[36px] leading-[1.08] font-extrabold tracking-[-0.035em] mt-6">
            All your money in one place.<br /><span className="text-primary-600">Your own phone.</span>
          </h1>
          <p className="text-neutral-600 dark:text-neutral-300 mt-3 text-[15px] leading-relaxed">
            Track investments, tax, loans and spending without signing up. Finora encrypts what you add and keeps it on this {device}, so we have nothing to read, sell or lose.
          </p>
        </div>
        <Section title="Where your data is">
          <DataMap />
          <button onClick={() => setSheet('privacy')} className="mt-3 px-1 inline-flex items-center gap-0.5 text-[13.5px] font-semibold text-primary-600">How to check this yourself <ChevronRight size={16} /></button>
        </Section>
        <Section title="What it does for you">
          <List>{HIGHLIGHTS.map(id => all.find(f => f.id === id)).map(f => f && <FeatureRow key={f.id} feature={f} />)}</List>
          <button onClick={() => setSheet('features')} className="mt-3 px-1 inline-flex items-center gap-0.5 text-[13.5px] font-semibold text-primary-600">See all {all.length} features <ChevronRight size={16} /></button>
        </Section>
      </div>

      <div className="sticky bottom-0 z-10 px-6 pt-3 space-y-2 border-t hairline bg-neutral-50 dark:bg-neutral-950" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}>
        <Button size="lg" fullWidth isLoading={opening} onClick={look}>Look around with sample data</Button>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="px-2" onClick={onStart}>Create my vault</Button>
          <Button variant="ghost" className="px-2" onClick={onExisting}>I already use Finora</Button>
        </div>
      </div>

      <Sheet open={sheet === 'privacy'} onClose={() => setSheet(null)} title="Where your data is"><PrivacyFacts /></Sheet>
      <Sheet open={sheet === 'features'} onClose={() => setSheet(null)} title="Everything Finora can do"><FeatureList items={all} /></Sheet>
    </div>
  );
};
