import { create, live, touch } from '../domain/records';
import { CARD_PAYMENT, recordsCardSpends } from '../domain/cards';
import type { ISODate } from '../domain/dates';
import type { EntryKind, MerchantRule, VaultData } from '../domain/types';

/** Built-in keyword → category hints, used until the user's own corrections take over. */
const KEYWORDS: [RegExp, string][] = [
  [/\b(swiggy|zomato|chai|tea|coffee|cafe|starbucks|restaurant|lunch|dinner|breakfast|snacks?|pizza|burger|dominos|kfc|mcdonald|biryani|food)\b/i, 'Food'],
  [/\b(bigbasket|blinkit|zepto|dmart|grocer(y|ies)|vegetables?|fruits?|milk|kirana|instamart|jiomart|more supermarket)\b/i, 'Groceries'],
  [/\b(uber|ola|rapido|metro|bus|auto|cab|taxi|train|irctc|parking|toll|fastag)\b/i, 'Transport'],
  [/\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian oil|shell)\b/i, 'Fuel'],
  [/\b(amazon|flipkart|myntra|ajio|meesho|nykaa|shopping|clothes|shoes|decathlon)\b/i, 'Shopping'],
  [/\b(electricity|bescom|msedcl|tata power|water bill|gas bill|broadband|wifi|jio|airtel|vi |vodafone|recharge|dth|postpaid|bill)\b/i, 'Bills & Utilities'],
  [/\b(rent|landlord|maintenance|society)\b/i, 'Rent'],
  [/\b(pharmacy|medicine|medical|hospital|doctor|clinic|apollo|1mg|pharmeasy|netmeds|lab test|dental)\b/i, 'Health'],
  [/\b(netflix|prime video|hotstar|spotify|movie|pvr|inox|bookmyshow|concert|gaming|steam|youtube premium)\b/i, 'Entertainment'],
  [/\b(flight|hotel|airbnb|makemytrip|goibibo|indigo|air india|vistara|oyo|trip|holiday)\b/i, 'Travel'],
  [/\b(school|college|tuition|course|udemy|coursera|books?|fees)\b/i, 'Education'],
  [/\b(salon|haircut|spa|parlour|grooming)\b/i, 'Personal Care'],
  [/\b(gift|donation|charity)\b/i, 'Gifts'],
];

const INCOME_KEYWORDS: [RegExp, string][] = [
  [/\b(salary|payroll|stipend)\b/i, 'Salary'],
  [/\b(interest|int\.? pd|sb int)\b/i, 'Interest'],
  [/\b(dividend|div)\b/i, 'Dividend'],
  [/\b(refund|cashback|reversal)\b/i, 'Refund'],
];

/** How people write that they paid a credit card bill. "450 swiggy credit card" is a purchase. */
const TYPED_CARD_BILL = /(?<!debit )\b(card|cc|amex|cred) (bill|dues?|payments?)\b/i;

/** How the same payment reads in a bank statement. */
const CARD_BILL = new RegExp([
  /\bcredit ?ca(r|rd|rds)?\b/, /\b(sbi|one) ?cards?\b/, /\b(amex|american express)\b/, /\bcred( ?club)?\b/,
  TYPED_CARD_BILL, /\bcc ?(bill|dues?|pay|payments?|pmt)/, /\bcc\b.*\bauto ?pay\b/, /\bauto ?pay\b.*\bcc\b/,
  /\bbill ?pay\b.*\d[x*]{4,}\d/,
].map(r => r.source).join('|'), 'i');
const NOT_CARD_BILL = /\b(fees?|charges?|interest|gst|emi|rent|refund|cashback|reversal|rewards?)\b/i;

/** And on the card's own statement. */
const CARD_RECEIPT = /\bpayment\b.*\bthank ?you\b|\bthank ?you\b.*\bpayment\b|\bauto ?pay\b.*\bthank ?you\b|\b(cc|credit ?card|bbps) (bill )?payment\b/i;
const MONEY_IN = /\b(payment|auto ?pay|net ?banking|tele ?transfer|neft|imps|bbps|billdesk)\b/i;

const isCardReceipt = (text: string) => CARD_RECEIPT.test(text) && !NOT_CARD_BILL.test(text) && !/^upi\b/i.test(text);

export const isCardBill = (text: string) => CARD_BILL.test(text) && !NOT_CARD_BILL.test(text);

/** Only a card's own statement thanks you for a payment. */
export function isCardStatement(rows: { narration: string; kind: EntryKind }[]): boolean {
  return rows.some(r => r.kind === 'INCOME' && isCardReceipt(r.narration));
}

/** "Swiggy*Order 1234 Bangalore" → "swiggy order". Digits and punctuation vary per transaction. */
export function merchantKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\b(upi|pos|imps|neft|rtgs|ach|nach|txn|ref|payment|paid|to|from|via|at|the|pvt|ltd|private|limited|india|in)\b/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1)
    .slice(0, 2)
    .join(' ');
}

function ruleFor(data: VaultData, text: string): MerchantRule | undefined {
  const key = merchantKey(text);
  return key ? live(data.merchantRules).find(r => r.key === key) : undefined;
}

/**
 * Whether this is a credit card bill being paid, which is not spending: what was bought is. When
 * nothing bought with a card is in Finora, the bill is the only record of it and stays an expense.
 */
export function suggestKind(data: VaultData, text: string, kind: Exclude<EntryKind, 'CARD_PAYMENT'>, date: ISODate, from: 'TYPED' | 'BANK' | 'CARD' = 'TYPED'): EntryKind {
  const said = ruleFor(data, text)?.kind;
  if (said) return said === 'CARD_PAYMENT' ? said : kind;
  const pays = kind === 'INCOME'
    ? from !== 'TYPED' && (isCardReceipt(text) || (from === 'CARD' && MONEY_IN.test(text) && !NOT_CARD_BILL.test(text)))
    : from !== 'CARD' && (from === 'BANK' ? isCardBill(text) : TYPED_CARD_BILL.test(text)) && recordsCardSpends(data, date);
  return pays ? 'CARD_PAYMENT' : kind;
}

export function suggestCategory(data: VaultData, text: string, kind: EntryKind): { category: string; paymentMethod?: string; learned: boolean } {
  if (kind === 'CARD_PAYMENT') return { category: CARD_PAYMENT, learned: false };
  const rule = ruleFor(data, text);
  if (rule && rule.category !== CARD_PAYMENT) return { category: rule.category, paymentMethod: rule.paymentMethod, learned: true };
  const table = kind === 'INCOME' ? INCOME_KEYWORDS : KEYWORDS;
  for (const [re, category] of table) if (re.test(text)) return { category, learned: false };
  return { category: kind === 'INCOME' ? 'Other Income' : 'Other', learned: false };
}

/**
 * Remember the user's choice for this merchant. Called when an entry is saved; the rule id is
 * derived from the merchant key so the same rule learned on two phones merges into one. Pass `said`
 * when the user corrected whether it is a card payment.
 */
export function learn(data: VaultData, text: string, category: string, paymentMethod?: string, said?: EntryKind): VaultData {
  const key = merchantKey(text);
  if (!key) return data;
  const id = `rule-${key.replace(/\s/g, '-')}`;
  const existing = data.merchantRules.find(r => r.id === id);
  const kind = said ?? (existing?.deletedAt ? undefined : existing?.kind);
  if (existing && !existing.deletedAt && existing.category === category && existing.paymentMethod === paymentMethod && existing.kind === kind) {
    return data;
  }
  const rule = existing
    ? touch(existing, { category, paymentMethod, kind, hits: existing.hits + 1, deletedAt: undefined })
    : create<MerchantRule>({ id, key, category, paymentMethod, kind, hits: 1 });
  const rules = existing ? data.merchantRules.map(r => (r.id === id ? rule : r)) : [...data.merchantRules, rule];
  return { ...data, merchantRules: rules };
}
