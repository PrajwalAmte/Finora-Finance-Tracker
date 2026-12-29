import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '../components/Button';
import { DepositView } from '../components/DepositView';
import { HoldingSheet } from '../components/HoldingSheet';
import { HeroCard, IconButton, List, Money, Row, Screen, Section, Stat, useMask } from '../components/kit';
import { TxnSheet } from '../components/TxnSheet';
import { useData, usePositions, useStore } from '../vault';
import { D } from '../../domain/money';
import { addMonths, today } from '../../domain/dates';
import { live, remove, touch } from '../../domain/records';
import { sortTxns } from '../../domain/portfolio';
import { isLongTerm } from '../../domain/tax/capitalGains';
import type { Txn, TxnKind } from '../../domain/types';
import { removeWithUndo } from '../actions';
import { day, pct, qty, tone, xirrPct } from '../format';
import { DEPOSIT_LABEL, TYPE_LABEL } from '../labels';

export default function HoldingPage() {
  const mask = useMask();
  const { id } = useParams();
  const navigate = useNavigate();
  const data = useData();
  const store = useStore();
  const positions = usePositions();
  const p = positions.find(x => x.holding.id === id);
  const [edit, setEdit] = useState(false);
  const [txnSheet, setTxnSheet] = useState<{ txn?: Txn; kind?: TxnKind } | null>(null);
  const txns = useMemo(() => sortTxns(live(data.txns).filter(t => t.holdingId === id)).reverse(), [data.txns, id]);

  if (!p) return <Screen title="Not found" back><p className="text-neutral-500">This holding was deleted.</p></Screen>;
  const h = p.holding;
  const owner = live(data.owners).find(o => o.id === h.ownerId);

  const deleteHolding = () => {
    removeWithUndo(store, 'holdings', h.id, `${h.name} deleted`, d => ({
      ...d,
      txns: d.txns.reduce((acc, t) => (t.holdingId === h.id && !t.deletedAt ? remove(acc, t.id) : acc), d.txns),
      sips: d.sips.map(s => (s.holdingId === h.id ? touch(s, { holdingId: undefined }) : s)),
    }));
    void navigate('/invest', { replace: true });
  };

  return (
    <Screen title={h.name} subtitle={[h.deposit ? DEPOSIT_LABEL[h.deposit.kind] !== h.name && DEPOSIT_LABEL[h.deposit.kind] : TYPE_LABEL[h.type], owner && live(data.owners).length > 1 ? owner.name : null, h.broker, h.isin].filter(Boolean).join(' · ')} back actions={<>
      <IconButton label="Edit" onClick={() => setEdit(true)}><Pencil size={18} /></IconButton>
      <IconButton label="Delete" onClick={deleteHolding}><Trash2 size={18} /></IconButton>
    </>}>
      {h.deposit ? <DepositView position={p} txns={txns} /> : <>
        <HeroCard>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">Value</div>
          <div className="font-display text-[36px] leading-tight font-extrabold tracking-[-0.03em] mt-1"><Money value={p.value} /></div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{qty(p.units)} units × <Money value={p.price} paise />{h.priceDate ? ` on ${day(h.priceDate, 'dd MMM')}` : ''}</div>
          <div className="grid grid-cols-3 gap-3 mt-4">
            <Stat label="Invested" value={<Money value={p.invested} short />} sub={<span className="text-neutral-500">avg <Money value={p.avgCost} paise /></span>} />
            <Stat label="Gain" value={<Money value={p.unrealized} short signed className={tone(p.unrealized)} />} sub={<span className={tone(p.unrealized)}>{pct(p.unrealizedPct)}</span>} />
            <Stat label="XIRR" value={<span className={tone(p.xirr ?? 0)}>{xirrPct(p.xirr)}</span>} />
          </div>
          {(p.realized.abs().gt(0) || p.dividends.gt(0)) && (
            <div className="grid grid-cols-3 gap-3 mt-3">
              <Stat label="Realised" value={<Money value={p.realized} short signed className={tone(p.realized)} />} />
              <Stat label="Dividends" value={<Money value={p.dividends} short />} />
            </div>
          )}
          {h.type === 'FD' && <p className="mt-3 text-xs text-neutral-500">Tap the pencil to add its interest rate. Its value then updates itself every day.</p>}
          {p.oversold && <p className="mt-3 text-xs text-warning-700 dark:text-warning-400">Sales exceed purchases here, so some buy history is missing. Import a full statement to fix returns and tax.</p>}
          {p.hasEstimated && <p className="mt-3 text-xs text-neutral-500">Some SIP installments use an estimated NAV. Import your latest CAMS/KFintech statement to replace them with exact units.</p>}
          <div className="grid grid-cols-3 gap-2 mt-4">
            <Button size="sm" variant="secondary" onClick={() => setTxnSheet({ kind: 'BUY' })}>Buy</Button>
            <Button size="sm" variant="secondary" disabled={p.units.lte(0)} onClick={() => setTxnSheet({ kind: 'SELL' })}>Sell</Button>
            <Button size="sm" variant="secondary" onClick={() => setTxnSheet({ kind: 'DIVIDEND' })}>Dividend</Button>
          </div>
        </HeroCard>

        {p.lots.length > 0 && (
          <Section title="Lots (sold first-in, first-out)">
            <List>
              {p.lots.map(l => {
                const lt = isLongTerm(h.taxClass, l.date, today());
                const gain = p.price.minus(l.costPerUnit).times(l.units);
                const ltOn = addMonths(l.date, h.taxClass === 'EQUITY' ? 12 : 24);
                return (
                  <Row
                    key={l.txnId} title={mask(`${qty(l.units)} units @ ₹${l.costPerUnit.toDecimalPlaces(2).toString()}`)}
                    subtitle={`${day(l.date)} · ${lt ? 'long term' : h.taxClass === 'DEBT' && l.date >= '2023-04-01' ? 'slab rate' : `long term from ${day(ltOn, 'dd MMM yy')}`}`}
                    trailing={<Money value={gain} short signed className={tone(gain)} />}
                  />
                );
              })}
            </List>
          </Section>
        )}

        <Section title={`Transactions (${txns.length})`}>
          <List>
            {txns.map(t => (
              <Row
                key={t.id} onClick={() => setTxnSheet({ txn: t })}
                title={t.kind === 'BUY' ? (t.sipId ? 'SIP installment' : 'Bought') : t.kind === 'SELL' ? 'Sold' : 'Dividend'}
                subtitle={mask(`${day(t.date)}${t.kind !== 'DIVIDEND' ? ` · ${qty(t.units)} @ ₹${D(t.price).toDecimalPlaces(2).toString()}` : ''}${t.estimated ? ' · estimated' : ''}`)}
                trailing={<Money value={t.kind === 'BUY' ? D(t.amount).neg() : t.amount} className={t.kind === 'BUY' ? '' : 'text-success-600'} />}
              />
            ))}
          </List>
        </Section>
      </>}

      <HoldingSheet open={edit} onClose={() => setEdit(false)} holding={h} />
      <TxnSheet open={!!txnSheet} onClose={() => setTxnSheet(null)} holdingId={h.id} txn={txnSheet?.txn} kind={txnSheet?.kind} maxUnits={p.units.toString()} />
    </Screen>
  );
}
