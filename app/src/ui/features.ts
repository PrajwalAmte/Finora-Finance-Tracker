import {
  ArrowLeftRight, CalendarClock, Cloud, CreditCard, EyeOff, FileSpreadsheet, FileUp, HardDriveDownload, HeartHandshake, Landmark, LineChart, PiggyBank,
  Receipt, Repeat, Scale, Scissors, Sparkles, Target, Users, Wallet,
} from 'lucide-react';
import { providers } from '../cloud/providers';
import { live } from '../domain/records';
import type { VaultData } from '../domain/types';

/**
 * Everything Finora can do, in one list. The welcome screen, the "Everything Finora can do" page and
 * Search all read it, so a feature added here is findable everywhere. Give each one the name its
 * screen uses and one short sentence.
 *
 * `?open=…` in a route opens that form on arrival; see useOpenParam.
 */
export interface Feature {
  id: string;
  group: FeatureGroup;
  icon: React.ElementType;
  title: string;
  body: string;
  route: string | ((data: VaultData) => string);
  /** Extra words people might search for. */
  words?: string;
  /** Left out when this says no. */
  available?: () => boolean;
}

type FeatureGroup = 'Investments' | 'Tax' | 'Spending' | 'Loans' | 'Planning' | 'Family' | 'Your data';

export const FEATURE_GROUPS: FeatureGroup[] = ['Investments', 'Tax', 'Spending', 'Loans', 'Planning', 'Family', 'Your data'];

const FEATURES: Feature[] = [
  {
    id: 'import', group: 'Investments', icon: FileUp, title: 'Import investments',
    body: 'Adds your funds and shares from a CAMS, CDSL, NSDL or broker file.',
    route: '/invest/import', words: 'kfintech cas statement pdf zerodha groww upstox demat mutual fund stocks',
  },
  {
    id: 'returns', group: 'Investments', icon: LineChart, title: 'See your returns',
    body: 'Yearly return (XIRR) for each investment and for all of them together.',
    route: '/invest', words: 'xirr profit gain portfolio nav price',
  },
  {
    id: 'months', group: 'Investments', icon: ArrowLeftRight, title: 'Compare two months',
    body: 'What moved your net worth this month and last month.',
    route: '/', words: 'net worth change difference last month this month history growth',
  },
  {
    id: 'sips', group: 'Investments', icon: Repeat, title: 'Track SIPs',
    body: 'Each installment is added to its fund on its date.',
    route: '/invest?open=sip', words: 'systematic investment monthly',
  },
  {
    id: 'deposits', group: 'Investments', icon: PiggyBank, title: 'Track FD, RD, EPF and PPF',
    body: 'Add the amount and rate. Finora works out the value every day.',
    route: '/invest?open=deposit', words: 'fixed recurring deposit provident fund interest maturity bank post office pf',
  },
  {
    id: 'gains', group: 'Tax', icon: Receipt, title: 'Estimate capital gains tax',
    body: 'For any of the last four years, with a Schedule 112A file for your return.',
    route: '/invest/tax', words: 'short long term ltcg stcg itr csv 112a income tax',
  },
  {
    id: 'harvest', group: 'Tax', icon: Scissors, title: 'Use your tax-free limit',
    body: 'See which units to sell and buy back to book gains without tax.',
    route: '/invest/tax', words: 'harvesting long term ltcg exemption save tax loss',
  },
  {
    id: 'quick-add', group: 'Spending', icon: Sparkles, title: 'Add an expense in one line',
    body: 'Type “200 chai upi yesterday”. Finora fills in the rest.',
    route: '/spend', words: 'expense quick add log category',
  },
  {
    id: 'bank', group: 'Spending', icon: FileSpreadsheet, title: 'Import a bank statement',
    body: 'An Excel or CSV file, sorted into categories, with duplicates left out.',
    route: '/spend/import', words: 'net banking hdfc icici sbi axis kotak csv excel expense',
  },
  {
    id: 'cards', group: 'Spending', icon: CreditCard, title: 'Track credit cards',
    body: 'What you owe and when it is due. Paying the bill is not counted as spending again.',
    route: '/spend?open=card', words: 'hdfc icici sbi axis amex cred bill payment dues pay',
  },
  {
    id: 'loans', group: 'Loans', icon: Landmark, title: 'Track loans',
    body: 'The balance updates itself on every EMI date.',
    route: '/loans', words: 'home car education personal outstanding schedule prepayment',
  },
  {
    id: 'prepay', group: 'Loans', icon: Scale, title: 'Prepay or invest?',
    body: 'See which one leaves you with more money.',
    route: d => {
      const loan = live(d.loans).find(l => !l.closedAt);
      return loan ? `/loans/${loan.id}/simulate` : '/loans?open=add';
    },
    words: 'simulator loan prepayment emi break-even',
  },
  {
    id: 'safe', group: 'Planning', icon: Wallet, title: 'Safe to spend',
    body: 'What is left this month after EMIs, SIPs, bills and savings.',
    route: '/plan', words: 'budget salary income left',
  },
  {
    id: 'calendar', group: 'Planning', icon: CalendarClock, title: 'See what is due',
    body: 'EMIs, SIPs, bills, card dues and income for the next 90 days.',
    route: '/plan', words: 'money calendar upcoming bill rent',
  },
  {
    id: 'goals', group: 'Planning', icon: Target, title: 'Plan for a goal',
    body: 'Link funds and SIPs to a goal to see if you are on track.',
    route: '/plan?open=goal', words: 'house retirement education inflation',
  },
  {
    id: 'family', group: 'Family', icon: Users, title: 'Add your family',
    body: 'See each person’s investments, or everyone’s together.',
    route: '/settings?open=family', words: 'spouse parents child member owner',
  },
  {
    id: 'emergency', group: 'Family', icon: HeartHandshake, title: 'Family emergency file',
    body: 'One PDF of every investment, loan and nominee, for the people who would need it.',
    route: '/settings?open=emergency', words: 'folio death will password',
  },
  {
    id: 'cloud', group: 'Your data', icon: Cloud, title: 'Cloud sync',
    body: 'An encrypted copy in your own Google Drive or Dropbox keeps your devices in step.',
    route: '/settings?open=cloud', words: 'backup', available: () => providers().length > 0,
  },
  {
    id: 'backup', group: 'Your data', icon: HardDriveDownload, title: 'Backup file',
    body: 'One encrypted file to keep anywhere or open on another device.',
    route: '/settings/backup', words: 'export import restore move new phone computer',
  },
  {
    id: 'excel', group: 'Your data', icon: FileSpreadsheet, title: 'Export to Excel',
    body: 'Holdings, transactions, spending and loans in one spreadsheet.',
    route: '/settings?open=data', words: 'report download',
  },
  {
    id: 'hide', group: 'Your data', icon: EyeOff, title: 'Hide amounts',
    body: 'Tap the eye and every amount turns into dots.',
    route: '/', words: 'privacy eye blur',
  },
];

export function features(): Feature[] {
  return FEATURES.filter(f => !f.available || f.available());
}

export function featureRoute(f: Feature, data: VaultData): string {
  return typeof f.route === 'function' ? f.route(data) : f.route;
}

export function searchFeatures(query: string): Feature[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return features().filter(f => {
    const text = `${f.title} ${f.body} ${f.group} ${f.words ?? ''}`.toLowerCase();
    return words.every(w => text.includes(w));
  });
}
