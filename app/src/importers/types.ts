import type { ISODate } from '../domain/dates';
import type { AssetType, EntryKind, TxnKind } from '../domain/types';

export interface ParsedTxn {
  date: ISODate;
  kind: TxnKind;
  units: string;
  price: string;
  amount: string;
  /** Statement says this was a SIP installment. */
  systematic: boolean;
}

export interface ParsedHolding {
  type: AssetType;
  name: string;
  isin?: string;
  symbol?: string;
  schemeCode?: string;
  folio?: string;
  amc?: string;
  units: string;
  /** Average cost per unit, when the statement gives one. */
  avgCost?: string;
  /** Latest price/NAV per unit, when the statement gives one. */
  price?: string;
  /** Full history (CAMS/KFintech detailed statements). When present it replaces avgCost. */
  transactions: ParsedTxn[];
  /** Units implied by the transactions differ from the closing balance (history incomplete). */
  historyMismatch?: boolean;
  /** Units held before the statement period started (CAMS "Opening Unit Balance"). Their purchase dates are not in the file. */
  openingUnits?: string;
}

type StatementSource = 'CAS_MF' | 'CAS_DEMAT' | 'BROKER_SHEET';

export interface StatementPreview {
  source: StatementSource;
  holdings: ParsedHolding[];
  warnings: string[];
  /** ISINs the file lists but that could not be imported, so they are not mistaken for sold. */
  skipped?: string[];
  statementDate?: ISODate;
  /** First day covered, for period statements. Units bought earlier have no dates in the file. */
  periodStart?: ISODate;
}

export interface ParsedBankTxn {
  date: ISODate;
  narration: string;
  amount: string;
  /** Which way the money moved on this statement. */
  kind: Exclude<EntryKind, 'CARD_PAYMENT'>;
  balance?: string;
  /** What Finora made of this row before it read CSV dates the Indian way, when that was different. */
  misread?: ParsedBankTxn;
}

export interface BankPreview {
  bankName?: string;
  transactions: ParsedBankTxn[];
}

export class ImportError extends Error {
  constructor(message: string, readonly code: 'PASSWORD_NEEDED' | 'PASSWORD_WRONG' | 'UNREADABLE' | 'UNRECOGNISED' = 'UNRECOGNISED') {
    super(message);
    this.name = 'ImportError';
  }
}
