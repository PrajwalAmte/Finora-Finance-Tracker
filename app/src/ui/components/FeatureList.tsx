import type React from 'react';
import { ChevronRight } from 'lucide-react';
import { FEATURE_GROUPS, type Feature } from '../features';
import { cx } from '../format';
import { List, Section } from './kit';

/** One feature: unlike Row, the description wraps, because it is the point. */
export const FeatureRow: React.FC<{ feature: Feature; onOpen?: () => void }> = ({ feature, onOpen }) => {
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag onClick={onOpen} className={cx('w-full flex items-start gap-3.5 px-4 py-3.5 text-left', onOpen && 'pressable active:bg-neutral-100 dark:active:bg-white/[0.04]')}>
      <span className="shrink-0 h-10 w-10 rounded-xl bg-primary-100 text-primary-700 dark:bg-primary-400/15 dark:text-primary-200 flex items-center justify-center"><feature.icon size={18} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold tracking-[-0.005em]">{feature.title}</span>
        <span className="block text-[13px] leading-snug text-neutral-500 dark:text-neutral-400 mt-0.5">{feature.body}</span>
      </span>
      {onOpen && <ChevronRight size={18} className="shrink-0 mt-2.5 text-neutral-400 dark:text-neutral-600" />}
    </Tag>
  );
};

/** Features by group. Without `onOpen` the rows are only descriptions (before a vault exists). */
export const FeatureList: React.FC<{ items: Feature[]; onOpen?: (f: Feature) => void }> = ({ items, onOpen }) => (
  <>
    {FEATURE_GROUPS.map(group => {
      const list = items.filter(f => f.group === group);
      if (list.length === 0) return null;
      return (
        <Section key={group} title={group}>
          <List>{list.map(f => <FeatureRow key={f.id} feature={f} onOpen={onOpen && (() => onOpen(f))} />)}</List>
        </Section>
      );
    })}
  </>
);
