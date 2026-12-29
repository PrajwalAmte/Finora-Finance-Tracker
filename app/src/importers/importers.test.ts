import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { parseCasLines, parseDematCas, parseMfCas } from './cas';
import { parseBankSheet, parseHoldingsSheet } from './sheets';
import { extractPdfLines } from './pdfText';
import { parseInvestmentStatement } from './index';
import { applyBankRows, applyStatement, missingFromFile, nameBroker, prepareBankRows, typedInStatement, withoutBroker } from './apply';
import { computePositions } from '../domain/portfolio';
import { netWorth } from '../domain/networth';
import { create, live, touch } from '../domain/records';
import { buy, holding, sell, vault } from '../domain/testFixtures';
import type { Entry, Goal, Holding, Sip, Txn, VaultData } from '../domain/types';
import { merge } from '../vault/merge';
import { ImportError, type StatementPreview } from './types';

const CAMS = `
Consolidated Account Statement
01-Jan-2023 To 26-Oct-2026
HDFC Mutual Fund
Folio No: 1234567 / 89    KYC: OK  PAN: OK
B205RG-HDFC Flexi Cap Fund - Direct Plan - Growth (Non-Demat) - ISIN: INF179K01UT0(Advisor: DIRECT) Registrar : CAMS
Opening Unit Balance: 0.000
05-Jan-2023  Purchase - Systematic Investment  5,000.00  4.000  1,250.00  4.000
05-Jan-2023  *** Stamp Duty ***  0.25
05-Feb-2023  Purchase - Systematic Investment  5,000.00  3.846  1,300.00  7.846
10-Mar-2024  Redemption  (2,800.00)  (2.000)  1,400.00  5.846
Closing Unit Balance: 5.846   NAV on 26-Oct-2026: INR 1,850.23   Total Cost Value: 7,323.00   Market Value on 26-Oct-2026: INR 10,816.44
Folio No: 99887766  KYC: OK
Parag Parikh Flexi Cap Fund - Direct Plan Growth (INF879O01027)
Opening Unit Balance: 10.000
05-Jan-2024  Purchase  10,000.00  20.000  500.00  30.000
Closing Unit Balance: 30.000   NAV on 26-Oct-2026: INR 80.50   Total Cost Value: 15,000.00
`.trim().split('\n');

const CDSL = `
CDSL Consolidated Account Statement as on 26-10-2026
ISIN  Security  Current Bal  Market Value
INE002A01018  RELIANCE INDUSTRIES LTD  10.000  29,500.00
INE009A01021  INFOSYS LIMITED  25.000  45,250.00
INE123A01011  DELISTED CO LTD  5.000  N.A.
INF204KB14I2  NIPPON INDIA ETF NIFTY BEES  100.000  27,000.00
`.trim().split('\n');

describe('parseMfCas (CAMS/KFintech)', () => {
  const res = parseMfCas(CAMS);

  it('reads folios, scheme names, ISINs and the full transaction history', () => {
    expect(res.holdings).toHaveLength(2);
    const [hdfc, ppfas] = res.holdings;
    expect(hdfc).toMatchObject({ isin: 'INF179K01UT0', folio: '1234567/89', units: '5.846', price: '1850.23', amc: 'HDFC Mutual Fund' });
    expect(hdfc.name).toBe('HDFC Flexi Cap Fund - Direct Plan - Growth');
    expect(hdfc.transactions.map(t => [t.date, t.kind, t.units, t.systematic])).toEqual([
      ['2023-01-05', 'BUY', '4', true],
      ['2023-02-05', 'BUY', '3.846', true],
      ['2024-03-10', 'SELL', '2', false],
    ]);
    expect(hdfc.historyMismatch).toBeUndefined();
    expect(ppfas.name).toBe('Parag Parikh Flexi Cap Fund - Direct Plan Growth');
  });

  it('flags a history that does not reach the closing balance', () => {
    expect(res.holdings[1].historyMismatch).toBe(true);
    expect(res.warnings.join(' ')).toContain('1 of 2 funds were bought before that');
  });

  it('is chosen automatically for CAMS statements', () => {
    expect(parseCasLines(CAMS).source).toBe('CAS_MF');
  });
});

describe('parseDematCas (CDSL/NSDL)', () => {
  const res = parseDematCas(CDSL);

  it('reads tabular rows, derives price from market value and skips N.A. rows', () => {
    expect(res.holdings.map(h => [h.isin, h.type, h.units, h.price])).toEqual([
      ['INE002A01018', 'STOCK', '10', '2950'],
      ['INE009A01021', 'STOCK', '25', '1810'],
      ['INF204KB14I2', 'ETF', '100', '270'],
    ]);
    expect(res.holdings[0].name).toBe('RELIANCE INDUSTRIES LTD');
    expect(res.warnings.some(w => w.includes('DELISTED'))).toBe(true);
    expect(res.statementDate).toBe('2026-10-26');
  });

  it('reads NSDL multi-line blocks', () => {
    const nsdl = ['NSDL Consolidated Account Statement', 'HDFC BANK LIMITED', 'INE040A01034', 'Balance 12.000', 'Market Value 19,800.00'];
    const [h] = parseDematCas(nsdl).holdings;
    expect(h).toMatchObject({ name: 'HDFC BANK LIMITED', units: '12', price: '1650' });
  });
});

function workbook(rows: (string | number)[][], bookType: XLSX.BookType = 'xlsx'): Uint8Array {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Holdings');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType }) as ArrayBuffer);
}

describe('broker holdings sheets', () => {
  it('finds the header row under a preamble and maps Zerodha-style columns', () => {
    const bytes = workbook([
      ['Holdings statement for client AB1234'],
      [],
      ['Symbol', 'ISIN', 'Sector', 'Quantity Available', 'Average Price', 'Previous Closing Price'],
      ['INFY', 'INE009A01021', 'IT', 25, 1500, 1810],
      ['NIFTYBEES', 'INF204KB14I2', 'ETF', 100, 240.5, 270],
      ['TOTAL', '', '', 125, '', ''],
    ]);
    const res = parseHoldingsSheet(bytes);
    expect(res.holdings.map(h => [h.symbol, h.isin, h.type, h.units, h.avgCost, h.price])).toEqual([
      ['INFY', 'INE009A01021', 'STOCK', '25', '1500', '1810'],
      ['NIFTYBEES', 'INF204KB14I2', 'ETF', '100', '240.5', '270'],
    ]);
  });

  it('derives cost and price from invested/current value totals (Groww mutual-fund export)', () => {
    const csv = new TextEncoder().encode([
      'Name,Mobile', 'Holding summary,', '',
      'Scheme Name,AMC,Category,Folio No.,Units,Invested Value,Current Value,Returns',
      'Quant Small Cap Fund Direct Plan Growth,Quant Mutual Fund,Equity,51085752323,131.135,39998.08,39042.04,-956.04',
    ].join('\n'));
    const [h] = parseHoldingsSheet(csv).holdings;
    expect(h).toMatchObject({ type: 'MUTUAL_FUND', units: '131.135', folio: '51085752323', amc: 'Quant Mutual Fund' });
    expect(Number(h.avgCost) * 131.135).toBeCloseTo(39998.08, 0);
    expect(Number(h.price) * 131.135).toBeCloseTo(39042.04, 0);
  });

  it('keeps codes that a CSV file writes as ="500325"', () => {
    const [h] = parseHoldingsSheet(new TextEncoder().encode('Instrument,ISIN,Qty.,Avg. cost,LTP\n="500325",INE002A01018,"1,000",1400.55,1500\n')).holdings;
    expect(h).toMatchObject({ symbol: '500325', units: '1000', avgCost: '1400.55', price: '1500' });
  });

  it('reads CSV and merges the same security across accounts', () => {
    const csv = new TextEncoder().encode('Instrument,Qty.,Avg. cost,LTP\nTCS,10,3000,4000\nTCS,10,3500,4000\n');
    const [h] = parseHoldingsSheet(csv).holdings;
    expect(h).toMatchObject({ name: 'TCS', units: '20', avgCost: '3250' });
  });
});

describe('bank statements', () => {
  it('reads debit/credit columns', () => {
    const bytes = workbook([
      ['HDFC BANK Ltd', 'Statement of account'],
      ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      ['01/10/26', 'UPI-SWIGGY-swiggy@icici-123', '0001', '01/10/26', 450, '', 10000],
      ['02/10/26', 'NEFT CR-ACME CORP-SALARY OCT', '0002', '02/10/26', '', 85000, 95000],
    ]);
    const res = parseBankSheet(bytes);
    expect(res.bankName).toBe('HDFC');
    expect(res.transactions.map(t => [t.date, t.kind, t.amount])).toEqual([
      ['2026-10-01', 'EXPENSE', '450'],
      ['2026-10-02', 'INCOME', '85000'],
    ]);
  });

  it('reads dates the Indian way in CSV files and in web pages saved as .xls', () => {
    const dates = (file: string) => parseBankSheet(new TextEncoder().encode(file)).transactions.map(t => t.date);
    for (const date of ['03/12/26', '03/12/2026', '3/12/2026', '03-12-26', '03-12-2026', '03.12.2026', '03 Dec 2026', '03-Dec-26', '2026-12-03']) {
      expect(dates(`Date,Narration,Debit,Credit\n${date},SWIGGY,"1,450.00",\n`), date).toEqual(['2026-12-03']);
      expect(dates(`<html><table><tr><td>Date</td><td>Narration</td><td>Debit</td><td>Credit</td></tr><tr><td>${date}</td><td>SWIGGY</td><td>450</td><td></td></tr></table></html>`), `${date} in a table`).toEqual(['2026-12-03']);
    }
  });

  it('reads a signed amount column with Dr/Cr type', () => {
    const csv = new TextEncoder().encode('Transaction Date,Description,Amount,Dr/Cr\n05-10-2026,AMAZON PAY,1299.00,DR\n06-10-2026,INTEREST,12.50,CR\n');
    const res = parseBankSheet(csv);
    expect(res.transactions.map(t => t.kind)).toEqual(['EXPENSE', 'INCOME']);
  });

  it('categorises rows, flags duplicates on re-import, and adds entries once', () => {
    const data = vault();
    const rows = prepareBankRows(data, [{ date: '2026-10-01', narration: 'UPI-SWIGGY-123', amount: '450', kind: 'EXPENSE' }]);
    expect(rows[0].category).toBe('Food');
    const once = applyBankRows(data, rows, { ownerId: 'self', paymentMethod: 'UPI' });
    expect(prepareBankRows(once.data, rows)[0].duplicate).toBe(true);
  });
});

describe('a bank CSV imported while Finora read 03/12/2026 as 12 March', () => {
  const csv = (...rows: string[]) => parseBankSheet(new TextEncoder().encode(['Date,Narration,Debit,Credit,Balance', ...rows].join('\n'))).transactions;
  const FILE = csv('03/12/2026,UPI-SWIGGY-123,450,,9550', '05/12/2026,NEFT ACME SALARY,,90000,99550', '15/12/2026,UPI-UBER-9,300,,99250');
  const opts = { ownerId: 'self', paymentMethod: 'UPI' };
  const add = (data: VaultData, rows: typeof FILE) => {
    const prepared = prepareBankRows(data, rows);
    return { prepared, ...applyBankRows(data, prepared.filter(r => !r.duplicate), opts) };
  };
  const before = () => add(vault(), FILE.map(r => r.misread ?? r)).data;
  const dates = (data: VaultData) => live(data.entries).map(e => e.date).sort();
  const edit = (data: VaultData, date: string, changes: Partial<Entry>): VaultData => ({ ...data, entries: data.entries.map(e => (e.date === date ? touch(e, changes) : e)) });

  it('importing it again corrects those entries and adds nothing', () => {
    expect(dates(before())).toEqual(['2026-03-12', '2026-05-12', '2026-12-15']);
    const again = add(before(), FILE);
    expect(again.prepared.map(r => [r.misdated?.date, r.duplicate])).toEqual([['2026-03-12', false], ['2026-05-12', false], [undefined, true]]);
    expect([again.added, again.corrected]).toEqual([0, 2]);
    expect(dates(again.data)).toEqual(['2026-12-03', '2026-12-05', '2026-12-15']);
    const third = add(again.data, FILE);
    expect([third.added, third.corrected]).toEqual([0, 0]);
  });

  it('keeps what the person changed, and leaves a date they corrected themselves', () => {
    const data = edit(edit(before(), '2026-03-12', { category: 'Office lunch', description: 'Team lunch', ownerId: 'spouse' }), '2026-05-12', { date: '2026-12-04' });
    const again = add(data, FILE);
    expect([again.added, again.corrected]).toEqual([0, 1]);
    expect(live(again.data.entries).find(e => e.amount === '450')).toMatchObject({ date: '2026-12-03', category: 'Office lunch', description: 'Team lunch', ownerId: 'spouse' });
    expect(dates(again.data)).toEqual(['2026-12-03', '2026-12-04', '2026-12-15']);
  });

  it('never moves an entry that is right: a real 12 March with the same text and amount', () => {
    const march = csv('12/03/2026,NETFLIX,199,,'), both = csv('12/03/2026,NETFLIX,199,,', '03/12/2026,NETFLIX,199,,');
    const again = add(add(vault(), march).data, both);
    expect([again.added, again.corrected]).toEqual([1, 0]);
    expect(dates(again.data)).toEqual(['2026-03-12', '2026-12-03']);
  });

  it('saves both of two identical rows, and brings back the one an old import dropped', () => {
    const rides = csv('03/12/2026,METRO,50,,', '03/12/2026,METRO,50,,');
    const fresh = add(vault(), rides);
    expect([fresh.added, live(fresh.data.entries).length]).toEqual([2, 2]);
    expect(add(fresh.data, rides).added).toBe(0);
    const again = add(add(vault(), [rides[0].misread!]).data, rides);
    expect([again.added, again.corrected]).toEqual([1, 1]);
    expect(dates(again.data)).toEqual(['2026-12-03', '2026-12-03']);
  });

  it('does not mix up a payment and its refund with the same text', () => {
    const file = csv('03/12/2026,UPI-SWIGGY,450,,', '03/12/2026,UPI-SWIGGY,,450,');
    const again = add(add(vault(), [file[1].misread!]).data, file);
    expect([again.added, again.corrected]).toEqual([1, 1]);
    expect(live(again.data.entries).map(e => `${e.date} ${e.kind}`).sort()).toEqual(['2026-12-03 EXPENSE', '2026-12-03 INCOME']);
  });

  it('two phones that both correct it end up with one entry', () => {
    const old = before(), a = add(old, FILE).data, b = add(old, FILE).data;
    expect(dates(merge(a, b).data)).toEqual(['2026-12-03', '2026-12-05', '2026-12-15']);
  });
});

describe('applyStatement', () => {
  it('imports transactions idempotently and replaces estimated SIP installments', () => {
    const preview = parseMfCas(CAMS);
    let data = vault();
    const first = applyStatement(data, preview, preview.holdings, { ownerId: 'self', asOf: '2026-10-26' });
    expect(first.holdingsAdded).toBe(2);
    data = first.data;
    const positions = computePositions(data, '2026-10-26');
    const hdfc = positions.find(p => p.holding.isin === 'INF179K01UT0')!;
    expect(hdfc.units.toNumber()).toBeCloseTo(5.846, 3);
    expect(hdfc.realizedLots).toHaveLength(1);
    expect(hdfc.xirr).not.toBeNull();
    const ppfas = positions.find(p => p.holding.isin === 'INF879O01027')!;
    expect(ppfas.units.toNumber()).toBe(30);

    const again = applyStatement(data, preview, preview.holdings, { ownerId: 'self', asOf: '2026-10-26' });
    expect(again.txnsAdded).toBe(0);
    expect(again.holdingsAdded).toBe(0);
  });

  it('adds an adjusting transaction for holdings-only statements', () => {
    const preview = parseDematCas(CDSL);
    const res = applyStatement(vault(), preview, preview.holdings, { ownerId: 'spouse', asOf: '2026-10-26' });
    const positions = computePositions(res.data, '2026-10-26');
    expect(positions.find(p => p.holding.isin === 'INE002A01018')!.units.toNumber()).toBe(10);
    expect(res.data.holdings.every(h => h.ownerId === 'spouse')).toBe(true);

    const smaller = { ...preview, holdings: [{ ...preview.holdings[0], units: '4' }] };
    const after = applyStatement(res.data, smaller, smaller.holdings, { ownerId: 'spouse', asOf: '2026-10-27' });
    expect(computePositions(after.data, '2026-10-27').find(p => p.holding.isin === 'INE002A01018')!.units.toNumber()).toBe(4);
  });
});

describe('holdings a new file no longer lists', () => {
  const file = (...rows: string[]) => parseHoldingsSheet(new TextEncoder().encode(['Instrument,Qty.,Avg. cost,LTP', ...rows].join('\n')));
  const load = (data: VaultData, preview: StatementPreview, asOf: string, sold?: string[]) =>
    applyStatement(data, preview, preview.holdings, { ownerId: 'self', broker: 'Zerodha', asOf, sold: sold && new Set(sold) });
  const names = (data: VaultData, preview: StatementPreview, ownerId = 'self') => missingFromFile(data, preview, { ownerId, broker: 'Zerodha', asOf: '2026-12-28' }).map(m => m.holding.name);
  const units = (data: VaultData) => Object.fromEntries(computePositions(data, '2026-12-28').map(p => [p.holding.name, p.units.toNumber()]));

  const november = load(vault(), file('INFY,40,1400,1500', 'TCS,10,3000,3200', 'HDFCBANK,20,800,900'), '2026-11-28').data;
  const december = file('INFY,25,1400,1500', 'HDFCBANK,20,800,900');

  it('records a sale only for the ones the person says they sold', () => {
    const [tcs] = missingFromFile(november, december, { ownerId: 'self', broker: 'Zerodha', asOf: '2026-12-28' });
    expect([tcs.holding.name, tcs.units.toNumber(), tcs.price.toNumber()]).toEqual(['TCS', 10, 3200]);

    const kept = load(november, december, '2026-12-28');
    expect(kept.holdingsSold).toBe(0);
    expect(units(kept.data)).toEqual({ INFY: 25, TCS: 10, HDFCBANK: 20 });

    const sold = load(november, december, '2026-12-28', [tcs.holding.id]);
    expect(sold.holdingsSold).toBe(1);
    expect(units(sold.data)).toEqual({ INFY: 25, TCS: 0, HDFCBANK: 20 });
    expect(netWorth(sold.data).netWorth.toNumber()).toBe(25 * 1500 + 20 * 900);
    expect(computePositions(sold.data, '2026-12-28').find(p => p.holding.name === 'TCS')!.realized.toNumber()).toBe(2000);

    // Asked once: the same file again has nothing left to ask, and buying again works.
    expect(names(sold.data, december)).toEqual([]);
    expect(units(load(sold.data, file('TCS,5,3300,3300'), '2026-12-28').data).TCS).toBe(5);
  });

  it('stays quiet about what the file cannot tell', () => {
    // Another person's shares, and shares typed in by hand.
    expect(names(november, december, 'spouse')).toEqual([]);
    expect(names({ ...november, holdings: november.holdings.map(h => ({ ...h, importSource: undefined })) }, december)).toEqual([]);
    // A file of only funds says nothing about shares.
    expect(names(november, { ...december, holdings: [{ type: 'MUTUAL_FUND', name: 'Some Fund', units: '10', transactions: [] }] })).toEqual([]);
    // Fund statements carry their own sales.
    expect(names(november, { ...december, source: 'CAS_MF' })).toEqual([]);
  });

  it('does not take a share the statement lists but could not price for sold', () => {
    const cdsl = parseDematCas(CDSL);
    expect(cdsl.skipped).toHaveLength(1);
    const pledged = holding({ name: 'Pledged', type: 'STOCK', isin: cdsl.skipped![0], importSource: 'CAS_DEMAT' });
    const data = vault({ holdings: [pledged], txns: [buy(pledged.id, '2026-01-01', '5', '100')] });
    expect(names(data, cdsl)).toEqual([]);
    expect(names(data, { ...cdsl, skipped: [] })).toEqual(['Pledged']);
  });

  it('never sells more than is still held when the statement is weeks old', () => {
    const tcs = november.holdings.find(h => h.name === 'TCS')!;
    const data = { ...november, txns: [...november.txns, sell(tcs.id, '2026-12-20', '4', '3300')] };
    expect(missingFromFile(data, december, { ownerId: 'self', broker: 'Zerodha', asOf: '2026-12-10' }).map(m => m.units.toNumber())).toEqual([6]);
  });
});

describe('the same share in different files', () => {
  const kite = (...rows: string[]) => parseHoldingsSheet(new TextEncoder().encode(['Instrument,Qty.,Avg. cost,LTP', ...rows].join('\n')));
  const withIsin = (...rows: string[]) => parseHoldingsSheet(new TextEncoder().encode(['Stock Symbol,ISIN Code,Quantity,Average Price,LTP', ...rows].join('\n')));
  const demat = (date: string, ...rows: string[]) => parseDematCas([`CDSL Consolidated Account Statement as on ${date}`, ...rows]);
  const infosys = (qty: string) => `INE009A01021  INFOSYS LIMITED  ${qty}  ${(Number(qty) * 1500).toFixed(2)}`;
  type Step = [StatementPreview, { broker?: string; asOf?: string; sold?: boolean }?];
  /** Import files one after another, today unless a date is given. */
  const run = (steps: Step[], start = vault()) => steps.reduce((data, [preview, { broker, asOf, sold } = {}]) => {
    const missing = missingFromFile(data, preview, { ownerId: 'self', broker, asOf });
    return applyStatement(data, preview, preview.holdings, { ownerId: 'self', broker, asOf, sold: sold ? new Set(missing.map(m => m.holding.id)) : undefined }).data;
  }, start);
  const held = (data: VaultData) => computePositions(data).filter(p => p.units.gt(0)).map(p => [p.holding.broker ?? '', p.units.toNumber()]).sort();
  const sales = (data: VaultData) => live(data.txns).filter(t => t.kind === 'SELL').length;
  const zerodha = { broker: 'Zerodha' }, groww = { broker: 'Groww' };

  it('adds up two brokers and keeps each one apart', () => {
    let data = run([[kite('INFY,40,1400,1500'), zerodha], [withIsin('INFY,INE009A01021,10,1450,1500'), groww]]);
    expect(held(data)).toEqual([['Groww', 10], ['Zerodha', 40]]);
    expect(sales(data)).toBe(0);
    // Next month each file changes only its own broker, in any order.
    data = run([[withIsin('INFY,INE009A01021,15,1450,1500'), groww], [kite('INFY,30,1400,1500'), zerodha]], data);
    expect(held(data)).toEqual([['Groww', 15], ['Zerodha', 30]]);
    expect(sales(data)).toBe(1);
    // One broker's file says nothing about the other's shares.
    expect(missingFromFile(data, kite('TCS,1,3000,3000'), { ownerId: 'self', ...groww }).map(m => m.units.toNumber())).toEqual([15]);
  });

  it('knows a share by its symbol or its ISIN, whichever file comes first', () => {
    const files: Step[] = [[kite('INFY,40,1400,1500'), zerodha], [demat('26-12-2026', infosys('40.000'))]];
    for (const steps of [files, [...files].reverse()]) {
      const data = run(steps);
      expect(held(data)).toEqual([['Zerodha', 40]]);
      expect(sales(data)).toBe(0);
      expect(live(data.holdings)).toMatchObject([{ symbol: 'INFY', isin: 'INE009A01021' }]);
    }
    // Brokers with their own codes or a series at the end, and a share typed in by hand.
    expect(held(run([[withIsin('INFTEC,INE009A01021,40,1400,1500'), zerodha], [kite('INFY-EQ,40,1400,1500'), zerodha]]))).toEqual([['Zerodha', 40]]);
    const typed = holding({ name: 'Infosys', type: 'STOCK', symbol: 'INFY.NS' });
    const start = vault({ holdings: [typed], txns: [buy(typed.id, '2024-01-01', '40', '1400')] });
    expect(held(run([[demat('26-12-2026', infosys('40.000'))]], start))).toEqual([['', 40]]);
  });

  it('counts a depository statement as the total of all brokers', () => {
    const cdsl = demat('26-12-2026', infosys('50.000'));
    const z = kite('INFY,40,1400,1500'), g = kite('INFY,10,1450,1500');
    const total = (data: VaultData) => held(data).reduce((s, [, u]) => s + Number(u), 0);
    const orders: Step[][] = [
      [[cdsl], [z, zerodha], [g, groww]], [[cdsl], [g, groww], [z, zerodha]],
      [[z, zerodha], [cdsl], [g, groww]], [[g, groww], [cdsl], [z, zerodha]],
      [[z, zerodha], [g, groww], [cdsl]],
    ];
    for (const steps of orders) {
      const data = run([...steps, ...steps]);
      expect(total(data)).toBe(50);
      expect(sales(data)).toBe(0);
    }
  });

  it('asks about units it cannot place, and moves them when they turn up', () => {
    const start = run([[demat('26-12-2026', infosys('50.000'))]]);
    const z = kite('INFY,40,1400,1500');
    expect(missingFromFile(start, z, { ownerId: 'self', ...zerodha }).map(m => [m.units.toNumber(), m.held.toNumber()])).toEqual([[10, 50]]);
    const sold = run([[z, { ...zerodha, sold: true }]], start);
    expect(held(sold)).toEqual([['Zerodha', 40]]);
    expect(sales(sold)).toBe(1);

    // Bought ten more: the statement shows it first, then the broker's file says where it is.
    const more = run([[z, zerodha], [demat('26-12-2026', infosys('50.000'))]]);
    expect(held(more)).toEqual([['', 10], ['Zerodha', 40]]);
    expect(held(run([[kite('INFY,50,1400,1500'), zerodha]], more))).toEqual([['Zerodha', 50]]);

    // Moved from one broker to the other.
    const moved = run([[z, zerodha], [kite('TCS,1,3000,3000'), zerodha], [z, groww]]);
    expect(held(moved)).toEqual([['Groww', 40], ['Zerodha', 1]]);
    expect(sales(moved)).toBe(0);
  });

  it('does not let an older statement undo a newer file', () => {
    const november = { ...zerodha, asOf: '2026-11-28' };
    const steps: Step[] = [[kite('INFY,40,1400,1500'), november], [kite('INFY,25,1400,1500'), zerodha]];
    for (const units of ['25.000', '40.000']) expect(held(run([...steps, [demat('26-12-2026', infosys(units))]]))).toEqual([['Zerodha', 25]]);
    // A real sale the statement does show.
    expect(held(run([steps[0], [demat('26-12-2026', infosys('30.000'))]]))).toEqual([['Zerodha', 30]]);
  });

  it('takes a sale from the broker whose own file has not confirmed its shares since', () => {
    const november = '2026-11-28';
    const both: Step[] = [[kite('INFY,15,1400,1500'), { ...zerodha, asOf: november }], [kite('INFY,20,1400,1500'), { ...groww, asOf: november }]];
    const data = run([...both, [kite('INFY,20,1400,1500'), groww], [demat('26-12-2026', infosys('25.000'))]]);
    expect(held(data)).toEqual([['Groww', 20], ['Zerodha', 5]]);
  });

  it('follows the same numbers going down and up again in one day', () => {
    const [a, b] = [kite('INFY,40,1400,1500'), kite('INFY,25,1400,1500')];
    expect(held(run([[a, zerodha], [b, zerodha], [a, zerodha], [b, zerodha], [a, zerodha]]))).toEqual([['Zerodha', 40]]);
  });

  it('asks once about files imported before brokers were recorded', () => {
    const old = applyStatement(vault(), kite('INFY,40,1400,1500'), kite('INFY,40,1400,1500').holdings, { ownerId: 'self' }).data;
    expect(withoutBroker(old, 'self')).toHaveLength(1);
    const data = nameBroker(old, withoutBroker(old, 'self'), 'Zerodha');
    expect(withoutBroker(data, 'self')).toEqual([]);
    expect(held(run([[kite('INFY,10,1400,1500'), groww]], data))).toEqual([['Groww', 10], ['Zerodha', 40]]);
  });

  it('adds up two demat accounts in one statement, but not repeats within one', () => {
    const accounts = (...lines: string[]) => demat('26-12-2026', ...lines).holdings.map(h => [h.isin, h.units]);
    const [a, b] = ['DP ID: 12081600  Client ID: 00000001', 'DP ID: 12088701  Client ID: 00000002'];
    expect(accounts(a, infosys('40.000'), b, infosys('10.000'))).toEqual([['INE009A01021', '50']]);
    expect(accounts('DP ID: 12081600', 'Client ID: 00000001', infosys('40.000'), 'DP ID: 12081600', 'Client ID: 00000002', infosys('10.000'))).toEqual([['INE009A01021', '50']]);
    expect(accounts(a, infosys('40.000'), a, infosys('40.000'))).toEqual([['INE009A01021', '40']]);
    expect(accounts(infosys('40.000'), a, infosys('40.000'))).toEqual([['INE009A01021', '40']]);
  });
});

describe('the same fund in different files', () => {
  const PPFAS = 'INF879O01027';
  const groww = (units: number) => parseHoldingsSheet(new TextEncoder().encode(`Scheme Name,ISIN,Units,Invested Value,Current Value\nParag Parikh Flexi Cap Fund Direct Growth,${PPFAS},${units},${units * 500},${units * 800}`));
  const cams = (from: string, to: string, ...folios: { folio: string; open: string; txns: string[]; close: string }[]) => parseMfCas([
    'Consolidated Account Statement', `${from} To ${to}`, 'PPFAS Mutual Fund',
    ...folios.flatMap(f => [`Folio No: ${f.folio}  KYC: OK`, `Parag Parikh Flexi Cap Fund - Direct Plan Growth (${PPFAS})`, `Opening Unit Balance: ${f.open}`, ...f.txns, `Closing Unit Balance: ${f.close}   NAV on ${to}: INR 80.50   Total Cost Value: 10,000.00`]),
  ]);
  const first = { folio: '111 / 0', open: '0.000', txns: ['05-Jan-2024  Purchase  10,000.00  20.000  500.00  20.000'], close: '20.000' };
  const second = { folio: '222 / 0', open: '0.000', txns: ['06-Jan-2024  Purchase  5,000.00  10.000  500.00  10.000'], close: '10.000' };
  const full = cams('01-Jan-2023', '30-Nov-2026', first);
  const run = (...steps: [StatementPreview, string?][]) => steps.reduce((data, [p, broker]) => applyStatement(data, p, p.holdings, { ownerId: 'self', broker }).data, vault());
  const total = (data: VaultData) => computePositions(data).reduce((s, p) => s + p.units.toNumber(), 0);

  it('replaces units from a broker file with the real history', () => {
    const data = run([groww(20), 'Groww'], [full]);
    expect(total(data)).toBe(20);
    expect(live(data.txns).map(t => t.date)).toEqual(['2024-01-05']);
    expect(total(run([full], [groww(20), 'Groww']))).toBe(20);
    // Two apps, two folios: the statement has both, and the files still agree afterwards.
    const both = cams('01-Jan-2023', '30-Nov-2026', first, second);
    expect(total(run([groww(20), 'Groww'], [groww(10), 'Kuvera'], [both], [both]))).toBe(30);
  });

  it('does not count an installment twice when the statement catches up', () => {
    const december = cams('01-Dec-2026', '26-Dec-2026', { folio: '111 / 0', open: '20.000', txns: ['05-Dec-2026  Purchase  1,000.00  2.000  500.00  22.000'], close: '22.000' });
    expect(total(run([full], [december], [december]))).toBe(22);
    const grown = applyStatement(run([full]), groww(22), groww(22).holdings, { ownerId: 'self', broker: 'Groww', asOf: '2026-12-10' }).data;
    expect(total(grown)).toBe(22);
    expect(total(applyStatement(grown, december, december.holdings, { ownerId: 'self' }).data)).toBe(22);
  });
});

describe('a fund typed in by hand, then its statement', () => {
  const PPFAS = 'INF879O01027';
  const NAME = 'Parag Parikh Flexi Cap Fund - Direct Plan Growth';
  type Folio = { folio?: string; name?: string; isin?: string; open?: string; txns?: string[]; close: string };
  const cams = (from: string, to: string, ...folios: Folio[]) => parseMfCas(['Consolidated Account Statement', `${from} To ${to}`, 'PPFAS Mutual Fund',
    ...folios.flatMap(f => [`Folio No: ${f.folio ?? '111 / 0'}  KYC: OK`, `${f.name ?? NAME} (${f.isin ?? PPFAS})`, `Opening Unit Balance: ${f.open ?? '0.000'}`, ...(f.txns ?? []), `Closing Unit Balance: ${f.close}   NAV on ${to}: INR 800.00   Total Cost Value: 11,000.00`])]);
  const first = '05-Jan-2024  Purchase  10,000.00  20.000  500.00  20.000';
  const full = cams('01-Jan-2023', '30-Nov-2026', { txns: [first], close: '20.000' });
  const december = cams('01-Dec-2026', '26-Dec-2026', { open: '20.000', txns: ['10-Dec-2026  Purchase - Systematic Investment  1,000.00  2.000  500.00  22.000'], close: '22.000' });

  const fund = (fields: Partial<Holding> = { isin: PPFAS }, ...entries: [string, string, Partial<Txn>?][]) => {
    const h = holding({ name: 'Parag Parikh Flexi Cap', ...fields });
    return { h, txns: entries.map(([date, units, extra]) => buy(h.id, date, units, '490', { source: 'MANUAL', ...extra })) };
  };
  const start = (...funds: ReturnType<typeof fund>[]) => vault({ holdings: funds.map(f => f.h), txns: funds.flatMap(f => f.txns) });
  const load = (data: VaultData, p: StatementPreview, keep: string[] = []) => applyStatement(data, p, p.holdings, { ownerId: 'self', keepTyped: new Set(keep) }).data;
  const total = (data: VaultData) => computePositions(data, '2027-01-31').reduce((s, p) => s + p.units.toNumber(), 0);
  const dates = (data: VaultData) => live(data.txns).map(t => t.date).sort();
  const asked = (data: VaultData, p: StatementPreview) => typedInStatement(data, p, p.holdings, 'self').map(t => [t.entries, t.units.toNumber()]);
  const typedToday = new Date().toISOString().slice(0, 10);

  it('replaces what was typed with the real transactions, whatever date was typed', () => {
    for (const date of ['2024-01-05', '2023-12-01', typedToday]) {
      const typed = start(fund({ isin: PPFAS, nominee: 'Asha' }, [date, '19.5']));
      expect(asked(typed, full)).toEqual([[1, 19.5]]);
      const data = load(typed, full);
      expect(total(data)).toBe(20);
      expect(dates(data)).toEqual(['2024-01-05']);
      expect(live(data.holdings)).toMatchObject([{ name: 'Parag Parikh Flexi Cap', nominee: 'Asha' }]);
      expect(asked(data, full)).toEqual([]);
      expect(total(load(data, full))).toBe(20);
    }
  });

  it('keeps a purchase made after the statement until a later statement has it', () => {
    const typed = start(fund({ isin: PPFAS }, ['2024-01-05', '20'], ['2026-12-10', '2']));
    expect(asked(typed, full)).toEqual([[1, 20]]);
    const november = load(typed, full);
    expect(total(november)).toBe(22);
    expect(asked(november, december)).toEqual([[1, 2]]);
    expect(total(load(november, december))).toBe(22);
  });

  it('keeps the typed dates of purchases from before the statement begins', () => {
    const exact = start(fund({ isin: PPFAS }, ['2024-01-05', '20']));
    expect(asked(exact, december)).toEqual([]);
    expect(dates(load(exact, december))).toEqual(['2024-01-05', '2026-12-10']);
    // Two short: only the difference is added, at the statement's own average cost.
    const short = load(start(fund({ isin: PPFAS }, ['2024-01-05', '18'])), december);
    expect(total(short)).toBe(22);
    expect(live(short.txns).find(t => t.id.startsWith('imp-open-'))).toMatchObject({ units: '2', price: '500' });
    // More than the statement ever had: the typed entry cannot be right.
    const over = start(fund({ isin: PPFAS }, ['2024-01-05', '25']));
    expect(asked(over, december)).toEqual([[1, 25]]);
    expect(total(load(over, december))).toBe(22);
  });

  it('finds the fund by scheme code, or by its words when only one fits', () => {
    const coded = { ...full, holdings: full.holdings.map(h => ({ ...h, schemeCode: '122639' })) };
    expect(total(load(start(fund({ schemeCode: '122639', isin: 'INF879O01019' }, ['2024-01-05', '20'])), coded))).toBe(20);
    for (const name of ['Parag Parikh Flexicap', 'parag parikh flexi cap direct', 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth Option']) expect(total(load(start(fund({ name }, ['2024-01-05', '20'])), full))).toBe(20);
    // One word is not enough, and neither are words that fit two funds.
    expect(asked(start(fund({ name: 'Parag Fund' }, ['2024-01-05', '20'])), full)).toEqual([]);
    const both = cams('01-Jan-2023', '30-Nov-2026', { txns: [first], close: '20.000' }, { folio: '222 / 0', name: 'Parag Parikh Flexi Cap Fund - Regular Plan Growth', isin: 'INF879O01019', txns: [first], close: '20.000' });
    expect(asked(start(fund({}, ['2024-01-05', '20'])), both)).toEqual([]);
  });

  it('leaves units alone when the person says they are not in the statement', () => {
    const typed = start(fund({ isin: PPFAS }, ['2024-03-01', '7']));
    const data = load(typed, full, [typed.holdings[0].id]);
    expect(total(data)).toBe(27);
    // They are a holding of their own from now on, so nobody is asked again.
    expect(asked(data, full)).toEqual([]);
    expect(total(load(load(data, full), december))).toBe(29);
  });

  it('joins several typed holdings of one fund, with their SIPs and goals', () => {
    const [a, b] = [fund({ isin: PPFAS }, ['2024-01-05', '10']), fund({ isin: PPFAS }, ['2024-01-05', '10'])];
    const sip = create<Sip>({ ownerId: 'self', name: 'PPFCF', holdingId: b.h.id, amount: '1000', dayOfMonth: 10, startDate: '2026-01-10', status: 'ACTIVE', autoRecord: true });
    const goal = create<Goal>({ name: 'House', targetAmount: '1', targetDate: '2030-01-01', inflationPct: '6', expectedReturnPct: '10', holdingIds: [a.h.id, b.h.id], sipIds: [] });
    const data = load({ ...start(a, b), sips: [sip], goals: [goal] }, december);
    expect(total(data)).toBe(22);
    expect(live(data.holdings).map(h => h.id)).toEqual([a.h.id]);
    expect(data.sips.map(s => s.holdingId)).toEqual([a.h.id]);
    expect(data.goals[0].holdingIds).toEqual([a.h.id]);
    expect(total(load(data, december))).toBe(22);
  });

  it('does not blame typed entries for an estimate or a sale it did not see', () => {
    const later = cams('01-Dec-2026', '26-Dec-2026', { open: '20.000', close: '20.000' });
    const estimated = start(fund({ isin: PPFAS }, ['2024-01-05', '20'], ['2026-11-05', '2', { source: 'SIP_AUTO', estimated: true }]));
    expect(asked(estimated, later)).toEqual([]);
    expect(dates(load(estimated, later))).toEqual(['2024-01-05']);
    // The first statement agreed with the typed entry, so a lower balance later is a sale.
    const data = load(load(estimated, later), cams('01-Mar-2027', '31-Mar-2027', { open: '18.000', close: '18.000' }));
    expect(live(data.txns).filter(t => t.kind === 'BUY').map(t => t.date)).toContain('2024-01-05');
  });

  it('does not add again what a newer broker file had already counted', () => {
    const groww = (units: number, start: VaultData) => {
      const p = parseHoldingsSheet(new TextEncoder().encode(`Scheme Name,ISIN,Units,Invested Value,Current Value\nParag Parikh Flexi Cap,${PPFAS},${units},${units * 500},${units * 800}`));
      const opts = { ownerId: 'self', broker: 'Groww', asOf: '2027-01-08' };
      return applyStatement(start, p, p.holdings, { ...opts, sold: new Set(missingFromFile(start, p, opts).map(m => m.holding.id)) }).data;
    };
    // Bought 2 in December, and 3 more in January that no statement has yet.
    for (const before of [vault(), load(vault(), full)]) {
      expect(total(load(groww(22, before), december))).toBe(22);
      expect(total(load(groww(25, before), december))).toBe(25);
    }
    // Sold 5 in January.
    expect(total(load(groww(15, load(groww(20, vault()), full)), december))).toBe(15);
    // A second folio that Groww does not show is not a sale.
    const two = cams('01-Jan-2023', '30-Nov-2026', { txns: [first], close: '20.000' }, { folio: '222 / 0', txns: ['06-Jan-2024  Purchase  5,000.00  10.000  500.00  10.000'], close: '10.000' });
    expect(total(load(groww(20, vault()), two))).toBe(30);
  });

  it('fits statements of any period together, in any order', () => {
    const month = (from: string, to: string, open: string, close: string, ...txns: string[]) => cams(from, to, { open, close, txns });
    const longer = cams('01-Jan-2023', '26-Dec-2026', { txns: [first, '10-Dec-2026  Purchase - Systematic Investment  1,000.00  2.000  500.00  22.000'], close: '22.000' });
    const orders = [[december, longer], [longer, december], [december, full], [full, december], [december, full, longer, december]];
    for (const order of orders) {
      const data = order.reduce((d, p) => load(d, p), vault());
      expect(total(data)).toBe(22);
      expect(dates(data)).toEqual(['2024-01-05', '2026-12-10']);
    }
    // Five were sold in a month that no statement covers.
    const sold = load(load(vault(), full), month('01-Jan-2027', '31-Jan-2027', '15.000', '15.000'));
    expect(total(sold)).toBe(15);
    expect(total(load(sold, month('01-Jan-2027', '31-Jan-2027', '15.000', '15.000')))).toBe(15);
    // A failed SIP in a month without transactions is no sale.
    const failed = start(fund({ isin: PPFAS }, ['2024-01-05', '20'], ['2026-10-05', '2', { source: 'SIP_AUTO', estimated: true }]));
    const quiet = load(failed, month('01-Oct-2026', '31-Oct-2026', '20.000', '20.000'));
    expect(total(quiet)).toBe(20);
    expect(live(quiet.txns).some(t => t.kind === 'SELL')).toBe(false);
  });

  it('puts right a fund that an older version had already doubled', () => {
    const once = load(vault(), full);
    const doubled = { ...once, txns: [...once.txns, buy(once.holdings[0].id, '2024-01-05', '20', '490', { source: 'MANUAL' })] };
    expect(total(doubled)).toBe(40);
    expect(asked(doubled, full)).toEqual([[1, 20]]);
    expect(total(load(doubled, full))).toBe(20);
    expect(total(load(doubled, december))).toBe(22);
  });

  it('counts two equal purchases on one day as two', () => {
    const twice = cams('01-Jan-2023', '30-Nov-2026', { txns: [first, '05-Jan-2024  Purchase  10,000.00  20.000  500.00  40.000'], close: '40.000' });
    expect(total(load(load(vault(), twice), twice))).toBe(40);
  });

  it('drops a SIP estimate the statement shows on another day, but not one from its last days', () => {
    const estimate = { source: 'SIP_AUTO', estimated: true } as const;
    const typed = start(fund({ isin: PPFAS }, ['2024-01-05', '20'], ['2026-12-03', '2', estimate], ['2026-12-24', '2', estimate]));
    expect(asked(typed, december)).toEqual([]);
    expect(dates(load(typed, december))).toEqual(['2024-01-05', '2026-12-10', '2026-12-24']);
  });

  it('does not double a share or fund typed with a later date than a statement without a history', () => {
    const infy = holding({ name: 'Infosys', type: 'STOCK', symbol: 'INFY' });
    const cdsl = parseDematCas(['CDSL Consolidated Account Statement as on 26-10-2026', 'INE009A01021  INFOSYS LIMITED  40.000  60,000.00']);
    expect(total(load(vault({ holdings: [infy], txns: [buy(infy.id, typedToday, '40', '1500')] }), cdsl))).toBe(40);
    const quiet = cams('01-Oct-2026', '31-Oct-2026', { open: '20.000', close: '20.000' });
    expect(total(load(start(fund({ isin: PPFAS }, [typedToday, '20'])), quiet))).toBe(20);
  });
});

describe('PDF text extraction', () => {
  function pdf(lines: string[], password?: string): Uint8Array {
    const doc = new jsPDF(password ? { encryption: { userPassword: password, ownerPassword: password, userPermissions: ['print'] } } : {});
    lines.forEach((l, i) => doc.text(l, 10, 20 + i * 8));
    return new Uint8Array(doc.output('arraybuffer'));
  }

  it('returns lines in reading order', async () => {
    const lines = await extractPdfLines(pdf(['Folio No: 123456', 'Closing Unit Balance: 10.000']));
    expect(lines).toEqual(['Folio No: 123456', 'Closing Unit Balance: 10.000']);
  });

  it('asks for a password and rejects a wrong one', async () => {
    const bytes = pdf(['secret'], 'abcde1234f01011990');
    await expect(extractPdfLines(bytes)).rejects.toMatchObject({ code: 'PASSWORD_NEEDED' });
    await expect(extractPdfLines(bytes, 'wrong')).rejects.toMatchObject({ code: 'PASSWORD_WRONG' });
    expect(await extractPdfLines(bytes, 'abcde1234f01011990')).toEqual(['secret']);
  });

  it('routes PDFs to the CAS parser', async () => {
    const res = await parseInvestmentStatement(pdf(['CDSL Consolidated Account Statement', 'INE002A01018  RELIANCE INDUSTRIES LTD  10.000  29,500.00']));
    expect(res.holdings[0].isin).toBe('INE002A01018');
    await expect(parseInvestmentStatement(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(ImportError);
  });
});

// Shape of a real CAMS "period" statement (1 Apr to 1 Nov): a wrapped scheme name, a fund house
// heading without "Mutual Fund", opening balances, and a folio with no transactions in the period.
const PERIOD_STATEMENT = [
  'Consolidated Account Statement',
  '01-Apr-2025 To 01-Nov-2026',
  'ICICI Prudential Mutual Fund',
  'Folio No: 1234567 / 99  PAN: ABCDE1234F  KYC: OK PAN: OK',
  'Jane Doe',
  'P9999-ICICI Prudential Large Cap Fund (erstwhile Bluechip Fund) - Direct Plan - Growth (formerly ICICI Prudential Focused Bluechip Equity  Registrar : CAMS',
  'Fund) (Non-Demat) - ISIN: INF109K016L0(Advisor: DIRECT)',
  'Opening Unit Balance: 100.000',
  '05-Apr-2025 SIP Purchase - Instalment 10/120 - DIRECT  5,000.00  50.000  100.00  150.000',
  '05-Apr-2025 *** Stamp Duty ***  0.25',
  'Page 2 of 4',
  'Consolidated Account Statement',
  '01-Apr-2025 To 01-Nov-2026',
  'Date  Transaction  Amount  Units  Price  Unit',
  'Closing Unit Balance: 150.000  NAV on 31-Oct-2026: INR 120.00  Total Cost Value: 15,000.00  Market Value on 31-Oct-2026: INR 18,000.00',
  'Current: Entry Load - NIL for all transactions, including, SIP / STPs accepted by the Fund.',
  'Folio No: 7654321 / 9  PAN: ABCDE1234F  KYC: OK PAN: OK',
  'Jane Doe',
  'P1234-ICICI Prudential Healthcare Fund - Direct Plan - Growth (Non-Demat) - ISIN: INF109KC1GH2(Advisor: DIRECT)  Registrar : CAMS',
  'Opening Unit Balance: 200.000',
  '*** No transactions during this statement period ***',
  'Closing Unit Balance: 200.000  NAV on 31-Oct-2026: INR 50.00  Total Cost Value: 8,000.00  Market Value on 31-Oct-2026: INR 10,000.00',
  'Quant MF',
  'Folio No: 99999999999 / 9  PAN: ABCDE1234F  PAN: OK',
  'JANE DOE',
  '999IBDGG-quant Small Cap Fund - Direct Plan (Demat) - ISIN: INF966L01689(Advisor: INZ000031633)  Registrar :',
  'KFINTECH',
  'Opening Unit Balance: 0.000',
  '05-Apr-2025 Additional Purchase  4,000.00  20.000  200.0000  20.000',
  'Closing Unit Balance: 20.000  NAV on 31-Oct-2026: INR 250.0000  Total Cost Value: 4,000.00  Market Value on 31-Oct-2026: INR 5,000.00',
];

describe('a CAMS period statement', () => {
  const res = parseMfCas(PERIOD_STATEMENT);

  it('reads the period, wrapped scheme names, and the right fund house for each folio', () => {
    expect(res.periodStart).toBe('2025-04-01');
    expect(res.statementDate).toBe('2026-11-01');
    expect(res.holdings.map(h => [h.name, h.amc, h.units])).toEqual([
      ['ICICI Prudential Large Cap Fund (erstwhile Bluechip Fund) - Direct Plan - Growth (formerly ICICI Prudential Focused Bluechip Equity Fund)', 'ICICI Prudential Mutual Fund', '150'],
      ['ICICI Prudential Healthcare Fund - Direct Plan - Growth', 'ICICI Prudential Mutual Fund', '200'],
      ['quant Small Cap Fund - Direct Plan', 'Quant MF', '20'],
    ]);
  });

  it('flags funds held before the period, with one plain-language warning', () => {
    expect(res.holdings.map(h => h.openingUnits)).toEqual(['100', '200', undefined]);
    expect(res.warnings[0]).toContain('2 of 3 funds were bought before that');
    expect(res.warnings[0]).toContain('since inception');
  });

  it('dates earlier units the day before the period and costs them from the statement, not from today', () => {
    const out = applyStatement(vault(), res, res.holdings, { ownerId: 'self' });
    const byUnits = (u: string) => out.data.txns.filter(t => t.units === u);
    // Large Cap: opening 100 units = total cost 15,000 less the 5,000 bought in the period → 10,000.
    const [open] = byUnits('100');
    expect(open).toMatchObject({ date: '2025-03-31', kind: 'BUY', amount: '10000', source: 'IMPORT' });
    // Healthcare had no transactions: its 200 units are one buy at cost, dated before the period.
    expect(byUnits('200')[0]).toMatchObject({ date: '2025-03-31', amount: '8000' });
    // A fund bought entirely inside the period gets no opening transaction.
    expect(out.data.txns.filter(t => t.date === '2025-03-31')).toHaveLength(2);
    const again = applyStatement(out.data, res, res.holdings, { ownerId: 'self' });
    expect(again.txnsAdded).toBe(0);
  });
});

describe('a CAMS statement as a real PDF', () => {
  // Small type so every line fits the page: pdf.js drops text that runs past the page edge.
  function camsPdf(password?: string): Uint8Array {
    const doc = new jsPDF(password ? { encryption: { userPassword: password, ownerPassword: password, userPermissions: ['print'] } } : {});
    doc.setFontSize(7);
    CAMS.forEach((l, i) => doc.text(l, 10, 15 + i * 6));
    return new Uint8Array(doc.output('arraybuffer'));
  }

  it('goes from PDF bytes to folios, units and transactions', async () => {
    const res = await parseInvestmentStatement(camsPdf());
    expect(res.source).toBe('CAS_MF');
    expect(res.holdings.map(h => [h.isin, h.units, h.transactions.length])).toEqual([['INF179K01UT0', '5.846', 3], ['INF879O01027', '30', 1]]);
  });

  it('opens a password-protected statement with the right password only', async () => {
    const bytes = camsPdf('me@example.com');
    await expect(parseInvestmentStatement(bytes)).rejects.toMatchObject({ code: 'PASSWORD_NEEDED' });
    await expect(parseInvestmentStatement(bytes, 'wrong')).rejects.toMatchObject({ code: 'PASSWORD_WRONG' });
    expect((await parseInvestmentStatement(bytes, 'me@example.com')).holdings).toHaveLength(2);
  });
});

describe('browsers without ReadableStream async iteration', () => {
  it('still reads every page (pdf.js getTextContent would fail with "undefined is not a function")', async () => {
    // Safari on many iPhones cannot `for await` over a ReadableStream.
    const proto = ReadableStream.prototype as unknown as Record<symbol | string, unknown>;
    const saved = { iter: proto[Symbol.asyncIterator], values: proto.values };
    delete proto[Symbol.asyncIterator];
    delete proto.values;
    try {
      const doc = new jsPDF();
      doc.setFontSize(7);
      CAMS.forEach((l, i) => doc.text(l, 10, 15 + i * 6));
      const res = await parseInvestmentStatement(new Uint8Array(doc.output('arraybuffer')));
      expect(res.holdings).toHaveLength(2);
    } finally {
      proto[Symbol.asyncIterator] = saved.iter;
      proto.values = saved.values;
    }
  });
});

describe('pdf.js build', () => {
  it('imports the legacy build, which carries the polyfills older phones need', async () => {
    // The regular build fails there on every PDF ("toHex is not a function"). Node 22 also lacks
    // those APIs, so the PDF tests above only pass because they run the legacy build too.
    const source = (await import('./pdfText.ts?raw')).default;
    const imports = [...source.matchAll(/await import\(\s*'(pdfjs-dist[^']*)'\s*\)/g)].map(m => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) expect(spec).toMatch(/^pdfjs-dist\/legacy\//);
  });
});
