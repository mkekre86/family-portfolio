---
name: update-docs-and-demo
description: Keep the user guide (site/), its screenshots, the demo data and the spec in step with the code. Use after any change to this project that a user could see or that changes behaviour - a screen, field, label, formula, alert, import, list value, migration or setting - before the work is called done or committed. Not needed for refactors, test-only or tooling changes with no visible effect.
---

# Update the docs and the demo after a code change

The guide in `site/` is for households, not developers, and every screenshot in it comes from the demo app. When the code changes, the guide, the screenshots, the demo data and the spec change with it, in the same commit.

## 1. Decide what the change touches

Run `git diff --stat` (plus untracked files) and list every user-visible effect: new or renamed screens, tabs, buttons, fields, list values, tile names, alerts, statuses, formulas, import behaviour, settings. If there is none, say so and stop.

Then find every place that mentions the old behaviour. Search, don't guess:

```bash
grep -rn -i "<old label or term>" site/*.md FAMILY_PORTFOLIO_SPEC.md README.md public/js server
```

| Code area | Guide page | Screenshots |
|---|---|---|
| `views/setup.js`, `routes/system.js` | `03-first-time-setup.md` | setup-1-household … setup-4-empty-dashboard |
| `views/settings.js` (household, members) | `03-first-time-setup.md` | settings-household, settings-members |
| `views/accounts.js`, bank/holding/liability routes | `04-add-accounts.md` | accounts-bank, accounts-bank-add, accounts-investment, accounts-holdings, accounts-holding-add, accounts-liabilities |
| `views/goals.js`, goal formulas in `calc.js` | `05-set-goals.md` | goals, goals-add, goals-retirement-helper, goal-detail |
| `views/allocations.js`, `routes/values.js` | `06-allocate-money.md` | allocations, allocations-edit, allocations-multi |
| `views/commitments.js` (SIPs, annual commitments, insurance, cash flow) | `07-cash-commitments.md` | commitments-sips, commitments-sip-add, commitments-annual, commitments-insurance, commitments-cashflow |
| `views/update.js` | `08-enter-values.md` | update-values, phone-update |
| `views/import.js`, `views/importReview.js`, `server/import/` | `09-import-statements.md` | import, import-review-owners, import-review |
| `views/dashboard.js`, `views/parts.js`, summary and alerts in `calc.js` | `10-dashboard.md`, `index.md` | dashboard, dashboard-goals |
| `views/journey.js`, `views/snapshot.js`, `services/snapshot.js` | `11-journey.md` | journey, journey-full, journey-compare |
| `views/reviews.js`, checklist migrations | `12-monthly-routine.md` | reviews, reviews-start, reviews-checklist |
| `views/settings.js` (backup, LAN), `start.sh` | `13-backup-privacy-phone.md`, `02-install.md` | settings-backup, settings-lan, phone-dashboard |
| Anything users ask about, new terms | `14-faq.md` (questions and glossary) | - |

A label used on several screens (for example a bank account's display name) appears in several screenshots. Retake all of them.

## 2. Update the demo data

`server/services/demo.js` seeds the made-up household used by `npm run demo` and by every screenshot. Make sure the change is visible in it:

- A new field or option has a realistic demo value, so the screenshot shows it filled in.
- A new alert, status or badge has demo data that triggers it, if the page explains it.
- Renamed list values (purposes, categories, types) use the new name.
- Keep it made-up: sample names ("Sample Bank", "Demo Fund"), round amounts, `last4` only, nothing from real statements.

Demo data is only seeded into an **empty** database, so an existing `demo.db` keeps its old data. To see the new demo, stop the demo app, then remove `demo.db` (and its `-wal`/`-shm` files) from the data folder (`~/FamilyPortfolioData`, or `FPT_DATA_DIR`) and start `npm run demo` again. Ask before deleting it if it might hold anything other than demo data. The screenshot script always uses a fresh temporary copy, so it needs no clean-up.

## 3. Update the guide

Edit the pages found in step 1. House style:

- Plain words for a non-technical household. Explain what to do and why, not how the code works. Short sentences, second person ("you").
- Bold the exact on-screen names of buttons, tabs, fields and tiles, spelled as the app spells them.
- Show a formula as words plus a worked example with demo-like numbers, as `10-dashboard.md` does.
- Link with relative `.md` links (`[Allocations](06-allocate-money.md#section)`). Jekyll turns them into page links.
- Keep each page's front matter (`title`, `nav_order`) and the ← / Next → line at the top.
- A new page needs front matter and a `nav_order`, and the following pages' `nav_order` and links must be renumbered.
- Add an FAQ entry or a glossary row when the change adds a term or is likely to confuse.

## 4. Retake the screenshots

```bash
npm run docs:screenshots -- <name> <name> ...
```

- Run it in the background. It can take a few minutes, and it walks through every step even when only some shots are named.
- A new screen or state needs a new `shot('name')` step in `scripts/docs-screenshots.mjs`, in journey order. Then reference `images/name.png` from the page with descriptive alt text.
- Open every retaken image and look at it. Check that the change is visible, no columns are cut off, no dialog is half-open, and no `null` or `undefined` appears.
- Delete images no page uses any more.

## 5. Update the spec and README

- **`FAMILY_PORTFOLIO_SPEC.md`:** update lookup lists (§4), formulas and tiles (§6, ask before changing a formula), alerts (§6.5), the API table and the acceptance tests the change affects.
- **`README.md`:** update it only when commands, setup or project structure change.

## 6. Check the result

1. Run `npm test`. It must pass.
2. Run `npm run docs:preview` and open http://127.0.0.1:4000/family-portfolio/.
   - Read the changed pages.
   - Click their links and anchors.
   - Search for the new terms.
   - Needs Ruby 3.3 (`brew install ruby@3.3`).
3. Run `grep -rn -i "<old term>" site/*.md` again. Nothing should remain except a deliberate "also called" note.
4. In the summary to the user, list the guide pages, screenshots, demo data and spec sections that changed, and anything left undone.

Commit the docs, screenshots and demo data together with the code change they describe.
