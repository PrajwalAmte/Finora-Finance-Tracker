/**
 * Read-only MCP server for Finora. Lets an AI assistant on your computer answer questions about
 * your money from an encrypted Finora file, decrypted in memory on this machine.
 *
 *   FINORA_FILE        path to a .finora backup, or the synced "Finora vault.finora-sync" file
 *   FINORA_PASSPHRASE  the vault passphrase (the recovery code works for the synced file)
 *
 * It never writes to the file. Whatever a tool returns becomes part of the chat, so it reaches the
 * model provider you chose: only connect it if you are comfortable with that.
 */
import { stat } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type { VaultData } from '../../src/domain/types';
import { readVaultFile } from './vaultFile';
import { capitalGains, cardsList, goalsList, holdingsList, loansList, overview, prepare, sipsList, spending, transactions, upcomingMoney } from './queries';

const file = process.env.FINORA_FILE;
const secret = process.env.FINORA_PASSPHRASE;
if (!file || !secret) {
  console.error('Set FINORA_FILE (path to a .finora or .finora-sync file) and FINORA_PASSPHRASE.');
  process.exit(1);
}

let cached: { mtimeMs: number; data: VaultData } | null = null;

/** Re-reads the file when it changes, so a fresh export or a sync from your phone shows up. */
async function load(): Promise<VaultData> {
  const { mtimeMs } = await stat(file!);
  if (!cached || cached.mtimeMs !== mtimeMs) cached = { mtimeMs, data: prepare(await readVaultFile(file!, secret!)) };
  return cached.data;
}

const server = new McpServer({ name: 'finora', version: '0.1.0' });

const respond = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (e: unknown) => ({ isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] });
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

function tool<S extends z.ZodRawShape>(name: string, description: string, shape: S, run: (data: VaultData, args: z.infer<z.ZodObject<S>>) => unknown) {
  server.registerTool(name, { description, inputSchema: shape, annotations: readOnly }, (async (args: z.infer<z.ZodObject<S>>) => {
    try {
      return respond(run(await load(), args));
    } catch (e) {
      return failure(e);
    }
  }) as never);
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

tool('finora_overview', 'Net worth, assets, liabilities, portfolio XIRR, allocation and this month\'s safe-to-spend. Start here.', {}, d => overview(d));
tool('finora_holdings', 'Investments with units, cost, current value, gain and XIRR. Filter by owner (family member name) or type (STOCK, MUTUAL_FUND, ETF, BOND, GOLD, FD for every kind of deposit…).',
  { owner: z.string().optional(), type: z.string().optional(), includeSold: z.boolean().optional() }, (d, a) => holdingsList(d, a));
tool('finora_spending', 'Spending, income and SIP investing for one month, by category, with the five largest expenses.',
  { month: z.string().regex(/^\d{4}-\d{2}$/, 'YYYY-MM').optional() }, (d, a) => spending(d, a.month));
tool('finora_transactions', 'Search income, expense and credit card payment entries by date range, category, kind or text. Returns at most 200 rows.',
  { from: date.optional(), to: date.optional(), category: z.string().optional(), kind: z.enum(['EXPENSE', 'INCOME', 'CARD_PAYMENT']).optional(), search: z.string().optional(), limit: z.number().int().min(1).max(200).optional() },
  (d, a) => transactions(d, a));
tool('finora_cards', 'Credit cards: still to pay on the last bill, its due date, spent since, and the total owed. Not part of net worth.', {}, d => cardsList(d));
tool('finora_loans', 'Loans: outstanding, rate, EMI, months left, interest still to pay, and whether repayment has started (moratorium).', {}, d => loansList(d));
tool('finora_upcoming', 'Money going out and coming in over the next N days (EMIs, SIPs, monthly deposits, bills, credit card dues, salary).',
  { days: z.number().int().min(1).max(120).optional() }, (d, a) => upcomingMoney(d, a.days ?? 30));
tool('finora_sips', 'Active and paused SIPs.', {}, d => sipsList(d));
tool('finora_goals', 'Goals with target amount and date.', {}, d => goalsList(d));
tool('finora_capital_gains', 'Estimated Indian capital-gains tax for a financial year (e.g. "2026-27"), with tax-gain harvesting ideas. An estimate, not tax advice.',
  { financialYear: z.string().regex(/^\d{4}-\d{2}$/).optional() }, (d, a) => capitalGains(d, a.financialYear));

await server.connect(new StdioServerTransport());
