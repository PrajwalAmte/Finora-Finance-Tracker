import type { Dec } from './money';
import type { ISODate } from './dates';

/** Every stored record carries these so that two devices can merge exports. */
export interface Base {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Deletion marker: deleted records stay in the vault so the delete reaches other devices on import. */
  deletedAt?: string;
}

export interface Owner extends Base {
  name: string;
  relation: 'SELF' | 'SPOUSE' | 'PARENT' | 'CHILD' | 'OTHER';
}

export type AssetType = 'MUTUAL_FUND' | 'STOCK' | 'ETF' | 'BOND' | 'GOLD' | 'FD' | 'OTHER';

/** How capital gains are taxed. Drives holding-period and rate lookups in the tax rules table. */
export type TaxClass = 'EQUITY' | 'DEBT' | 'OTHER';

export type DepositKind = 'FD' | 'RD' | 'EPF' | 'PPF';

/** What a deposit's value is worked out from. Money in and out are its transactions. */
export interface Deposit {
  kind: DepositKind;
  /** Percent a year. */
  rate: Dec;
  maturityDate?: ISODate;
  /** The bank pays the interest out instead of adding it. */
  paidOut?: boolean;
  /** Goes in every month after `monthlyFrom`, on the same day of the month. */
  monthly?: Dec;
  monthlyFrom?: ISODate;
  /** The real balance on a day, from a passbook or a renewal. The rate counts from there. */
  balance?: Dec;
  balanceDate?: ISODate;
  /** When it was typed in, to tell which of that day's transactions it already has. */
  balanceSetAt?: string;
  /** What it was saved as until its rate was added, if it is older than that. */
  earlier?: { type: AssetType; until: ISODate };
}

export interface Holding extends Base {
  ownerId: string;
  name: string;
  type: AssetType;
  taxClass: TaxClass;
  symbol?: string;
  isin?: string;
  schemeCode?: string;
  folio?: string;
  broker?: string;
  /** Date of the last file from that broker that listed it. */
  brokerAsOf?: ISODate;
  amc?: string;
  /** Set for FD, RD, EPF and PPF, all of type 'FD'. One of that type without it is from before these existed. */
  deposit?: Deposit;
  /** Latest known price per unit. */
  currentPrice?: Dec;
  priceDate?: ISODate;
  /** Fair market value per unit on 31 Jan 2018, for grandfathered equity bought before 1 Feb 2018. */
  fmv2018?: Dec;
  nominee?: string;
  importSource?: string;
}

export type TxnKind = 'BUY' | 'SELL' | 'DIVIDEND';

/** Holdings are derived from these; quantity and cost are never stored on the holding. */
export interface Txn extends Base {
  holdingId: string;
  date: ISODate;
  kind: TxnKind;
  units: Dec;
  price: Dec;
  /** Gross cash amount of the transaction (units × price for buys/sells, cash received for dividends). */
  amount: Dec;
  charges?: Dec;
  sipId?: string;
  /** Closes a deposit, whatever its value was worked out to be. */
  closes?: boolean;
  /** True when recorded automatically at an approximate NAV; a statement import replaces it. */
  estimated?: boolean;
  source?: 'MANUAL' | 'SIP_AUTO' | 'IMPORT';
}

export type SipStatus = 'ACTIVE' | 'PAUSED' | 'STOPPED';

export interface Sip extends Base {
  ownerId: string;
  name: string;
  holdingId?: string;
  schemeCode?: string;
  isin?: string;
  amount: Dec;
  dayOfMonth: number;
  startDate: ISODate;
  endDate?: ISODate;
  status: SipStatus;
  /** Record installments automatically on app open, at the latest known NAV. */
  autoRecord: boolean;
  /** Date of the last installment that was recorded or skipped. */
  lastInstallment?: ISODate;
}

export type InterestType = 'SIMPLE' | 'COMPOUND';
export type Compounding = 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export interface Loan extends Base {
  ownerId: string;
  name: string;
  lender?: string;
  accountRef?: string;
  principal: Dec;
  /** Annual rate in percent, e.g. "8.5". */
  annualRate: Dec;
  interestType: InterestType;
  compounding: Compounding;
  startDate: ISODate;
  tenureMonths: number;
  emi: Dec;
  emiDay: number;
  /** Moratorium: no EMI falls due before this date (education loans). Interest keeps building until then. */
  firstEmiDate?: ISODate;
  /** Outstanding balance as of `balanceAsOf`; the catch-up engine moves it forward. */
  balance: Dec;
  balanceAsOf: ISODate;
  closedAt?: ISODate;
}

type LoanEventKind = 'EMI' | 'PREPAYMENT';

export interface LoanEvent extends Base {
  loanId: string;
  date: ISODate;
  kind: LoanEventKind;
  amount: Dec;
  interest?: Dec;
  principal?: Dec;
  balanceAfter?: Dec;
  auto?: boolean;
}

/** A card payment only clears what is owed on a card: what was bought with the card is the spending. */
export type EntryKind = 'EXPENSE' | 'INCOME' | 'CARD_PAYMENT';
type EntrySource = 'MANUAL' | 'QUICK_ADD' | 'IMPORT' | 'RECURRING';

export interface Entry extends Base {
  ownerId: string;
  kind: EntryKind;
  date: ISODate;
  amount: Dec;
  description: string;
  category: string;
  paymentMethod: string;
  /** The credit card used, or for a card payment the card it pays. */
  cardId?: string;
  source: EntrySource;
  /** Identifies the statement row this came from, so importing it again adds nothing. */
  sourceRef?: string;
  /** The monthly bill or loan this pays. Safe to spend already sets that money aside. */
  recurringId?: string;
}

export interface Card extends Base {
  ownerId: string;
  name: string;
  /** Day of the month the bill is made, and the day it has to be paid by. */
  billDay: number;
  dueDay: number;
  /** What the bank said on `asOf` was still to pay on the bill of `billDate`. Everything after it comes from entries. */
  due: Dec;
  billDate: ISODate;
  asOf: ISODate;
}

export interface Recurring extends Base {
  name: string;
  kind: 'EXPENSE' | 'INCOME';
  amount: Dec;
  dayOfMonth: number;
  category: string;
  active: boolean;
  /** Charged to this credit card every month. */
  cardId?: string;
}

export interface Goal extends Base {
  name: string;
  /** Target in today's money; inflation is applied up to the target date. */
  targetAmount: Dec;
  targetDate: ISODate;
  inflationPct: Dec;
  expectedReturnPct: Dec;
  holdingIds: string[];
  sipIds: string[];
}

export interface MerchantRule extends Base {
  /** Normalised merchant key, also the record id suffix. */
  key: string;
  category: string;
  paymentMethod?: string;
  /** Set when the person corrected whether this is a card payment. */
  kind?: EntryKind;
  hits: number;
}

/** What net worth is made of. */
export interface NetWorthParts<T> {
  investments: T;
  deposits: T;
  /** Still owed, as a positive amount. */
  loans: T;
}

export interface Snapshot extends Base {
  date: ISODate;
  assets: Dec;
  liabilities: Dec;
  netWorth: Dec;
  invested: Dec;
  byType: Record<string, Dec>;
  /** The same for each family member. Older snapshots do not have it. */
  byOwner?: Record<string, NetWorthParts<Dec>>;
}

export interface Settings {
  updatedAt: string;
  categories: string[];
  incomeCategories: string[];
  paymentMethods: string[];
  autoLockMinutes: number;
  privacyMode: boolean;
  theme: 'system' | 'light' | 'dark';
  /** Marginal slab rate in percent used for slab-taxed gains. */
  slabRatePct: Dec;
  /** Money set aside each month before "safe to spend". */
  monthlySavingsTarget: Dec;
  dismissedInsights: string[];
  lastExportAt?: string;
  lastPriceRefreshAt?: string;
  emergencyNotes?: string;
}

interface Meta {
  schemaVersion: 2;
  deviceId: string;
  createdAt: string;
  lastCatchUpDate?: ISODate;
}

export interface VaultData {
  owners: Owner[];
  holdings: Holding[];
  txns: Txn[];
  sips: Sip[];
  loans: Loan[];
  loanEvents: LoanEvent[];
  cards: Card[];
  entries: Entry[];
  recurring: Recurring[];
  goals: Goal[];
  merchantRules: MerchantRule[];
  snapshots: Snapshot[];
  settings: Settings;
  meta: Meta;
}

export type CollectionName = {
  [K in keyof VaultData]: VaultData[K] extends Base[] ? K : never;
}[keyof VaultData];

export const COLLECTIONS: CollectionName[] = [
  'owners', 'holdings', 'txns', 'sips', 'loans', 'loanEvents',
  'cards', 'entries', 'recurring', 'goals', 'merchantRules', 'snapshots',
];
