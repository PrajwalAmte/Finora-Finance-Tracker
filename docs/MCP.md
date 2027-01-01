# Finora MCP server

A small, **read-only** [MCP](https://modelcontextprotocol.io) server that lets an AI assistant on your computer (Claude Desktop, Claude Code, any MCP client) answer questions about your money, for example "How much did I spend on food in November?" or "Which funds are below what I paid?".

It runs on your own machine, reads an encrypted Finora file and decrypts it in memory. It never writes to the file, and nothing is uploaded by the server itself.

## Privacy: read this first

Finora's promise is that your data stays on your device. An MCP server changes one thing: **whatever a tool returns becomes part of your chat with the assistant, so it reaches the model provider you chose.** Only connect it if you are comfortable with that. It is off until you set it up, and it never needs your Google or Dropbox sign-in.

Choices made to limit exposure:

- Read-only tools only; no tool can add, edit or delete anything.
- Output is rounded numbers and short text. Account numbers, PAN, phone numbers and notes are never returned.
- The passphrase stays in the environment of the server process, not in the chat.

## Where the file comes from

Pick one:

| Source | How |
|---|---|
| **Backup file** (simplest) | In the app: Settings → Backup file → Save encrypted backup. Put the `.finora` file on your computer. Save a new one when you want newer data. |
| **Synced file** | With Google Drive or Dropbox linked, the app keeps `Finora vault.finora-sync` in your cloud account. Download it (or use the Drive desktop app). It updates whenever the app syncs, and the server re-reads it when it changes. For this file the recovery code also works as the secret. |

## Set up

```bash
cd app && npm install
```

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "finora": {
      "command": "npx",
      "args": ["tsx", "tools/mcp/server.ts"],
      "cwd": "/absolute/path/to/Finora/app",
      "env": {
        "FINORA_FILE": "/absolute/path/to/Finora backup.finora",
        "FINORA_PASSPHRASE": "the passphrase of that file"
      }
    }
  }
}
```

**Claude Code:**

```bash
claude mcp add finora --env FINORA_FILE="/path/to/backup.finora" --env FINORA_PASSPHRASE="..." -- /absolute/path/to/Finora/app/node_modules/.bin/tsx /absolute/path/to/Finora/app/tools/mcp/server.ts
```

The passphrase sits in that config file in plain text, so keep the file private. To limit the damage of a leaked config, give the backup file a different passphrase from your vault.

## Tools

| Tool | Answers |
|---|---|
| `finora_overview` | Net worth, assets, liabilities, portfolio XIRR, allocation, this month's safe-to-spend. Good first call. |
| `finora_holdings` | Each investment: units, cost, value, gain, XIRR. Filter by owner or type. |
| `finora_spending` | One month: spent, income, SIPs invested, by category, largest expenses. |
| `finora_transactions` | Search entries by dates, category, kind or text (up to 200 rows). |
| `finora_cards` | What is owed on each credit card, and when the bill is due. |
| `finora_loans` | Outstanding, rate, EMI, months left, interest to pay, moratorium status. |
| `finora_upcoming` | Money going out and coming in over the next N days. |
| `finora_sips`, `finora_goals` | Lists. |
| `finora_capital_gains` | Estimated tax for a financial year with harvesting ideas (an estimate, not advice). |

The server applies today's catch-up in memory (EMIs, SIP buys, salary and bill entries), so figures match what the app shows now. Prices are whatever the file last held; the server does not fetch live prices.

## Development

Code is in `app/tools/mcp/` (`vaultFile.ts` opens files, `queries.ts` holds the logic, `server.ts` is the MCP wiring). It reuses the app's own domain code, so the numbers match the app. Tests: `npm test`.
