# Family Portfolio Tracker

A small, private app for tracking your family's money and goals over time. It runs on your own computer. Nothing is sent over the internet.

- Record bank accounts, investments, loans, insurance, SIPs and yearly commitments for everyone in the household.
- Assign every rupee to a goal, such as retirement, education or an emergency fund.
- Watch net worth and goal funding change month by month. The Journey keeps one point per month by itself.
- Follow monthly, quarterly and annual review checklists, and keep a journal of decisions.
- Import CAS statements (PDF) from CAMS, KFintech and CDSL. Statements issued by NSDL are rejected for now.

The app computes and displays. It does not give investment advice.

**New here?** The step-by-step [user guide](https://mkekre86.github.io/dashboard/) walks you through installing, setting up your household and the monthly routine, with screenshots. Its source is in [`site/`](site/index.md).

## Install (Mac)

1. Install **Node.js**, version 20 or later. Download the LTS version from [nodejs.org](https://nodejs.org), or run `brew install node@24`.
2. Download this folder and put it anywhere you like.
3. Double-click **Start.command**. The first run takes a minute while it sets itself up. If macOS blocks it, right-click the file and choose **Open**.

Your browser opens at `http://127.0.0.1:4810`, and a short setup wizard asks for your household name and members.

## Start and stop

| To | Do this |
|---|---|
| Start | Double-click **Start.command** |
| Stop | Double-click **Stop.command** |
| Run in a terminal instead | `npm install` once, then `npm start`. Press Ctrl+C to stop. |

On Linux use `start.sh` and `stop.sh`. On Windows use `start.bat` and `stop.bat`.

## Try it with made-up data

```bash
npm run demo
```

The demo uses its own database, `demo.db`, so it never touches your real figures.

## The routine

1. **Monthly or quarterly:** open **Update Values**, enter what changed and press **Save all**. This month's Journey updates itself, and it is frozen when the month ends.
2. **Import:** alternatively, upload your CAS PDFs under **Import**. Review each proposed change, then commit.
3. **Allocations:** give any unallocated money a goal. Tick several rows to give them one split together.
4. **Reviews:** tick off the checklist and note any decisions.
5. **Journey:** see how things have changed.

## Where your data lives

Your data is in `FamilyPortfolioData` in your home folder, outside the app folder. It survives stopping, restarting and upgrading.

- **Backups** happen automatically on each start and before each import or change to a frozen Journey month. The newest 20 are kept in `FamilyPortfolioData/backups`.
- **Export and restore** are under **Settings → Backup & data**.

To change the port or data folder, copy `config.example.json` to `config.json` and edit it. The `FPT_DATA_DIR` and `FPT_PORT` environment variables also work.

## Privacy and security

- The app listens only on your own computer unless you turn on LAN mode.
- It makes no outside network requests and has no analytics.
- Only the last 4 characters of account, folio and policy numbers are stored. Imports match accounts using salted hashes.
- CAS PDFs and their passwords are read in memory and never saved.
- **The database file is not encrypted.** Turn on **FileVault** (System Settings → Privacy & Security) to protect it if your Mac is lost or stolen.
- Don't type full account numbers or passwords into Notes.

### Using it from phones at home (optional)

**Settings → LAN mode** lets devices on your Wi-Fi use the app. It requires a 4 to 8 digit PIN, and restarting the app turns it on. Traffic on your home network is not encrypted, so use it only on a Wi-Fi network you trust.

## Upgrading

Replace the app folder with the new version, keeping `FamilyPortfolioData` where it is. The database upgrades itself on the next start, after making a backup.

## For developers

```bash
npm test
```

```bash
npm run dev
```

The user guide lives in `site/` as Markdown. After a screen changes, refresh its screenshots from the demo app with `npm run docs:screenshots` (needs Google Chrome). To retake only some, name them: `npm run docs:screenshots -- dashboard goals`. Pushing changes under `site/` to `main` republishes the guide through `.github/workflows/pages.yml`.

To preview the guide before pushing, run `npm run docs:preview` and open http://127.0.0.1:4000/dashboard/. Pages rebuild as you save. It needs Ruby 3.3 (`brew install ruby@3.3`; Ruby 4 is too new for GitHub Pages' Jekyll) and installs the same `github-pages` gem GitHub uses into `scripts/docs-preview/vendor/` on first run.

See `FAMILY_PORTFOLIO_SPEC.md` for requirements and `CLAUDE.md` for how the code is organised.

## License

MIT
