# Developing Finora

You need Node 22.

```bash
cd app
npm install
npm run dev        # http://localhost:5173, prices included
npm test           # maths, tax, encryption, storage, importers, sync, MCP
npm run lint
npm run build      # typecheck, then the production build in dist/
npm run preview    # serves that build at http://localhost:4173, with the offline service worker
```

CI runs lint, tests and the build on every push. Vercel deploys each push (see [HOSTING.md](HOSTING.md)).

## Every year

- **After the Union Budget (1 February):** update the rates in `src/domain/tax/rules.ts` if they changed, add a test, and publish before 1 April. Add a new rule instead of editing an old one, because past years still use it.

## When a statement does not import

CAMS, KFintech, the depositories and banks change their layouts from time to time.

1. Put the real file in `app/testdata/private/`. Git ignores that folder.
2. Follow the note at the top of `tools/inspect-statement.test.ts`. It writes a masked copy of the text, with names, numbers and PAN hidden, to `tools/out/`.
3. Fix the parser in `src/importers/`, and add a test using a few masked lines.

## Before a release

Run through [TESTING.md](TESTING.md). An installed app keeps its old build until the person taps **Update**. Settings shows the build time at the bottom.
