<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-horizontal-dark.svg">
    <img src="brand/logo-horizontal.svg" alt="Family Portfolio" width="420">
  </picture>
</p>

<p align="center"><strong>Every rupee your family owns, linked to a goal, tracked month by month.</strong><br>
A free, private app that runs on your own computer. No cloud, no sign-up, no tracking.</p>

<p align="center">
  <a href="https://mkekre86.github.io/family-portfolio/"><b>User guide</b></a> ·
  <a href="#install">Install</a> ·
  <a href="#try-it-with-made-up-data">Try the demo</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1c5fb0">
  <img alt="Node 20 or later" src="https://img.shields.io/badge/node-%E2%89%A520-1c5fb0">
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-0b6b3a">
  <img alt="No tracking" src="https://img.shields.io/badge/tracking-none-0b6b3a">
</p>

![The Family Portfolio Dashboard, showing made-up demo data](site/images/dashboard.png)

## Why Family Portfolio

Most families keep their money in a spreadsheet that one person understands, or in an app that wants their bank logins. Family Portfolio is neither. It keeps everything the household owns and owes in one place, gives every rupee a job, and remembers how things looked last month, last year and five years ago.

| | |
|---|---|
| <img src="brand/feature-icons/blue/family.svg" width="28"> **The whole household** | Bank accounts, mutual funds, shares, PPF, FDs, loans, insurance, SIPs and cash in hand, for every member. |
| <img src="brand/feature-icons/blue/goals.svg" width="28"> **Every rupee has a job** | Link accounts to goals like retirement, education and the emergency fund. Goal costs are adjusted for inflation, and the app tells you the monthly SIP needed to get there. |
| <img src="brand/feature-icons/blue/journey.svg" width="28"> **See the journey** | One snapshot a month, kept automatically and frozen when the month ends. Watch net worth and each goal grow over the years. |
| <img src="brand/feature-icons/blue/import.svg" width="28"> **Less typing** | Import CAS statements (PDF) from CAMS, KFintech, MF Central and CDSL. Review every change before it is saved. |
| <img src="brand/feature-icons/blue/commitments.svg" width="28"> **Nothing slips** | Reminders for premiums, school fees, FD maturities and values you haven't updated in a while. |
| <img src="brand/feature-icons/blue/reviews.svg" width="28"> **A calm routine** | Monthly, quarterly and annual checklists, plus a journal of the decisions you made and why. |
| <img src="brand/feature-icons/blue/private.svg" width="28"> **Private by design** | Runs only on your computer. No outside network requests, no analytics. Only the last 4 digits of account numbers are stored. |

Family Portfolio calculates and shows the numbers. It does not give investment advice, connect to your bank, or move money. The decisions stay yours.

## Install

You need **Node.js 20 or later**. Download the LTS version from [nodejs.org](https://nodejs.org).

1. Click **Code → Download ZIP** on this page, unzip it, and move the folder somewhere permanent, such as Documents.
2. Start the app:
   - **Mac:** double-click `Start.command`. If macOS blocks it, right-click it and choose **Open**.
   - **Windows:** double-click `start.bat`.
   - **Linux:** run `./start.sh`.
3. Your browser opens at `http://127.0.0.1:4810`. A short setup wizard asks for your household's name and members.

The first start takes a minute while it sets itself up. To stop, use `Stop.command`, `stop.bat` or `stop.sh`.

The [user guide](https://mkekre86.github.io/family-portfolio/) walks you through every step with screenshots, from gathering your papers to the 15-minute monthly routine.

## Try it with made-up data

```bash
npm install
npm run demo
```

The demo has its own database, so it never touches your real figures.

## Your data and privacy

- Everything lives in one folder, `FamilyPortfolioData` in your home folder, separate from the app. It survives restarts and upgrades.
- The app backs itself up on every start and before every import. The newest 20 backups are kept.
- CAS PDFs and their passwords are read in memory and never saved.
- **The database file is not encrypted.** Turn on FileVault (Mac) or BitLocker (Windows) to protect it if your computer is lost.
- **LAN mode** (optional) lets phones on your home Wi-Fi use the app, behind a PIN.

See [Keep your data safe](https://mkekre86.github.io/family-portfolio/13-backup-privacy-phone.html) for details, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Upgrading

Download the new version and replace the app folder. Keep `FamilyPortfolioData` where it is. The database upgrades itself on the next start, after making a backup.

## Status and limits

- Built for Indian households: rupees, lakhs and crores, SIPs, PPF and CAS statements.
- CDSL-issued CAS statements have been tested against real statements. CAMS and KFintech layouts have been tested against synthetic samples only. NSDL-issued statements are not supported yet. [Sharing an anonymised layout](CONTRIBUTING.md#help-with-statement-formats) is the most useful contribution you can make.

## For developers

Express and SQLite on the back end, plain HTML, CSS and JavaScript modules on the front end. No framework and no build step.

```bash
npm install
npm test       # runs the full test suite against temporary databases
npm run dev    # restarts on change
```

- Requirements: [`FAMILY_PORTFOLIO_SPEC.md`](FAMILY_PORTFOLIO_SPEC.md)
- How the code is organised: [`CLAUDE.md`](CLAUDE.md)
- How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md)
- What changed: [`CHANGELOG.md`](CHANGELOG.md)

## License

[MIT](LICENSE). Free to use, change and share.
