import type React from 'react';
import { Cell, Pie, PieChart as RechartsPieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { inr } from '../format';

interface Slice {
  name: string;
  value: number;
}

// Brand iris first, then bright tones that sit well on both the ink and the light background.
const COLORS = ['#7466F1', '#2DD4BF', '#F472B6', '#FBBF24', '#60A5FA', '#FB923C', '#3DDC97', '#C084FC', '#FF6B6B', '#94A3B8'];

const color = (i: number) => COLORS[i % COLORS.length];

const SliceTooltip: React.FC<{ active?: boolean; payload?: { payload: Slice }[]; total: number; hideValues: boolean }> = ({ active, payload, total, hideValues }) => {
  if (!active || !payload?.length) return null;
  const { name, value } = payload[0].payload;
  return (
    <div className="surface rounded-xl px-3.5 py-2.5 shadow-card max-w-[220px] text-[13px]">
      <div className="font-semibold">{name}</div>
      <div className="num text-neutral-500 dark:text-neutral-400">{!hideValues && `${inr(value)} · `}{((value / total) * 100).toFixed(1)}%</div>
    </div>
  );
};

/** Donut with the largest share in the middle and a legend below. `hideValues` shows shares only, never amounts. */
export const PieChart: React.FC<{ data: Slice[]; hideValues: boolean; className?: string }> = ({ data, hideValues, className }) => {
  const slices = data.filter(d => d.value > 0);
  if (slices.length === 0) return null;
  const total = slices.reduce((sum, d) => sum + d.value, 0);
  const top = slices.reduce((a, b) => (b.value > a.value ? b : a));

  return (
    <div className={className}>
      <div className="relative">
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="font-display text-xl font-extrabold num">{((top.value / total) * 100).toFixed(0)}%</div>
          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 max-w-[90px] truncate">{top.name}</div>
        </div>
        <ResponsiveContainer width="100%" height={170}>
          <RechartsPieChart>
            <Pie data={slices} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="56%" outerRadius="82%" paddingAngle={slices.length > 1 ? 2 : 0} cornerRadius={6} stroke="none">
              {slices.map((s, i) => <Cell key={s.name} fill={color(i)} />)}
            </Pie>
            <Tooltip content={<SliceTooltip total={total} hideValues={hideValues} />} wrapperStyle={{ outline: 'none' }} />
          </RechartsPieChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2 mt-3 px-2">
        {slices.map((s, i) => (
          <li key={s.name} className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color(i) }} />
            <span className="text-xs text-neutral-700 dark:text-neutral-300 truncate max-w-[130px]" title={s.name}>{s.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
