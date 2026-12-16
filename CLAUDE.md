# CLAUDE.md

Family Portfolio Tracker: a local, single-household web app. Requirements are in `FAMILY_PORTFOLIO_SPEC.md`, cited below as §n, FR-n, NFR-n, AT-n and CT-n.

## Commands

```bash
npm test                # all tests, run serially against temporary databases
node --test --test-name-pattern="CT-24" test/import/flow.test.js   # one test
npm start               # http://127.0.0.1:4810, data in ~/FamilyPortfolioData
npm run dev             # restart on change, no browser
npm run demo            # made-up data in demo.db
npm run test:private    # real statements in git-ignored test/private/
```

Node 20 or later. Installed here with Homebrew as `node@24`. `FPT_DATA_DIR`, `FPT_PORT` and `FPT_NO_OPEN` override the config. Use a temporary `FPT_DATA_DIR` for manual testing so the real database stays untouched.

## Architecture

Express plus `better-sqlite3`, with a vanilla ES-module front end. No framework and no build step.

- `server/calc.js` is pure, has no database access, and is the **only** place formulas exist (NFR-15). `services/dataset.js` loads rows and hands them to it.
- `server/http.js` holds `ApiError`, field validation (`validateBody`), `audit` and `crudRouter`. Most tables are a field definition in `routes/entities.js`.
- `server/app.js` wires routes and is separate from `index.js` so tests can run the real app (`test/helpers/server.js`).
- `server/migrations/NNN_*.sql` run in order at startup with foreign keys off, so table rebuilds work.
- `public/js/lib.js` has `h()`, `api()`, `fmt`, and the `buildForm`, `formDialog` and `crudSection` helpers. `public/js/app.js` is the hash router. Each screen is one module in `public/js/views/`.

### CAS import (§12, `server/import/`)

Upload → `pipeline.js` (validate, hash) → `worker.js` (pdf.js extraction plus parsing, in a killable thread) → adapter → `stageStatement` writes the batch → `owners.js` → `match.js` → `reconcile.js` (rules R1 to R7) → user review → `commit.js` → optional `revert.js`.

- Matching and reconciliation run only once every owner is resolved. Deciding an owner item re-runs `analyse`, which rebuilds the other review items.
- Every write in `commit.js` goes through `TrackedWrites`, which records inverse operations in `audit_log`. `revert.js` replays them, so new commit writes must use it too.
- Adapters are unit-tested against synthetic layouts in `test/fixtures/cas/`. After changing an adapter, inspect any golden-file differences before accepting them.

## Rules that must hold

- Money is integer **paise** everywhere in the database and API. The UI converts. Rates and percentages are fractions.
- An observation is never overwritten by a later date. Same date replaces that row. As-of date D uses the latest observation on or before D.
- Closed and linked holdings stay in calculations: their zero observation handles later dates, and past dates still need their value.
- Allocation changes end the old row and insert a new one. Past rows are never edited.
- One snapshot per month (`services/snapshot.js`). The current month is open and rebuilt automatically by `syncMonths`. Frozen months are never changed without the user's confirmation: only refresh or delete, each after a backup.
- Never store full account, folio, DP/client or PAN numbers. Only `*_last4` and salted hashes. PDFs and passwords stay in memory and out of logs.
- Imports change only units, price, value and status. Never owner, allocations, confirmed asset class, equity share or notes.
- User data never reaches `innerHTML`. Use `h()`.
- SQL is parameterised. Table and column names interpolated into SQL must come from code or be checked against `PRAGMA table_info`.
- No external network requests. Chart.js is vendored in `public/vendor/`.

## Working rules (§14)

- Ask before adding a dependency (runtime limit is 6, currently 5), changing the money unit, or changing a §6 formula.
- `npm test` must pass before moving on. Add tests with each change, named after the requirement ID where there is one.
- Every change a user could see, or that changes behaviour, also updates the user guide (`site/`), its screenshots, the demo data (`server/services/demo.js`) and the spec, in the same commit. Follow the `update-docs-and-demo` skill (`.claude/skills/update-docs-and-demo/SKILL.md`) before calling the work done.
- Keep each screen module under about 400 lines.
- Test fixtures are synthetic. Real statements go only in `test/private/`.

## Known limitations

- `Family_Portfolio_Tracker_v2.xlsx` was not available when this was built. The Excel import's column names and the starter-goal costs (`insertStarterGoals` in `routes/system.js`) are assumptions to verify against the workbook.
- The CDSL-issued layout (`adapters/cdslStatement.js`) has been checked against real statements. The other CAS adapters have only run against synthetic layouts. `parse.js` rejects real NSDL-issued statements until a sample confirms that layout; `adapters/nsdl.js` only knows a synthetic one. Try real statements with `npm run test:private` and adjust the regexes in `server/import/adapters/` as needed.
