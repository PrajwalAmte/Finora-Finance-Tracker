import { CREDIT_CARD, usualCard } from '../domain/cards';
import { live } from '../domain/records';
import type { Entry, VaultData } from '../domain/types';

/*
 * "Paid with" is one choice on screen: the name of a payment method, or the id of a card. Once there
 * are cards, they are offered by name in place of "Credit Card".
 */

export function paidWithOptions(data: VaultData, current?: string): { value: string; label: string }[] {
  const cards = live(data.cards).map(c => ({ value: c.id, label: c.name }));
  const methods = data.settings.paymentMethods.filter(m => m !== CREDIT_CARD || cards.length === 0 || current === CREDIT_CARD);
  return [...methods.map(m => ({ value: m, label: m })), ...cards];
}

export function readPaidWith(data: VaultData, choice: string): Pick<Entry, 'paymentMethod' | 'cardId'> {
  return live(data.cards).some(c => c.id === choice) ? { paymentMethod: CREDIT_CARD, cardId: choice } : { paymentMethod: choice, cardId: undefined };
}

/** What to preselect for a method that was typed or learned. */
export function choiceFor(data: VaultData, method: string): string {
  return (method === CREDIT_CARD && usualCard(data)?.id) || method;
}

export function cardName(data: VaultData, id?: string): string | undefined {
  return live(data.cards).find(c => c.id === id)?.name;
}
