# Developing Finora

You need Node 22.

```bash
cd app
npm install
npm run dev        # http://localhost:5173, prices included
npm run check      # everything CI runs; do this before you push
```

One at a time:

```bash
npm test           # maths, tax, encryption, storage, importers, sync, MCP
npm run e2e        # functional tests: builds the app and uses it in your Chrome, at phone sizes
npm run lint       # also refuses commented-out code, TODOs and divider comments
npm run unused     # files, exports and packages nothing uses
npm run build      # typecheck, then the production build in dist/
npm run preview    # serves that build at http://localhost:4173, with the offline service worker
```

CI runs all of this on every push and pull request, and checks the packages that ship for known security holes. Vercel deploys each push to `main` by itself, and does not wait for CI unless you tell it to (see [HOSTING.md](HOSTING.md)).

## Functional tests

They are in `app/e2e/`. `app.ts` has the steps they share. Every test runs on 29 December 2026 with made-up prices, and also fails if the app logs an error or contacts any other website.

`fixtures/released-vault.json` is a vault saved by the version released on 27 December 2026. If the test that opens it fails, the change would lock people out of their data: fix the change, not the file.

## Every year

- **After the Union Budget (1 February):** update the rates in `src/domain/tax/rules.ts` if they changed, add a test, and publish before 1 April. Add a new rule instead of editing an old one, because past years still use it.

## When a statement does not import

CAMS, KFintech, the depositories and banks change their layouts from time to time.

1. Put the real file in `app/testdata/private/`. Git ignores that folder.
2. Follow the note at the top of `tools/inspect-statement.test.ts`. It writes a masked copy of the text, with names, numbers and PAN hidden, to `tools/out/`.
3. Fix the parser in `src/importers/`, and add a test using a few masked lines.

## Before a release

Run through [TESTING.md](TESTING.md). An installed app keeps its old build until the person taps **Update**. Settings shows the build time at the bottom.
