# Family Portfolio Tracker — Requirements Specification

**Version:** 1.1 · **Date:** 10-Nov-2026 · *v1.1 adds automated CAS import (§12) and its tests (§13.2)*
**Source:** `Family_Portfolio_Tracker_v2.xlsx` (Excel workbook), its goal-based process, and the Phase 3 tracking routine
**Audience:** Claude Code, which builds it; the household, which uses it
**Status:** Ready for implementation

---

## 1. Purpose

Turn the family's Excel portfolio tracker into a small local web app with a database behind it. Its main new capability is **history**: every balance, valuation and goal status is kept with a date, so the family can see how their finances have changed over time.

### 1.1 Goals
1. **Record** every family financial asset, liability, insurance policy, SIP and recurring commitment, owned by any household member.
2. **Assign** every rupee to a financial goal (emergency fund, annual commitments, education, retirement, etc.), with percentage splits.
3. **Track the journey** with dated valuations and one snapshot per month, kept automatically and frozen once the month ends, shown as trends over time.
4. **Support the process**: monthly, quarterly and annual review checklists, life-event playbooks and a decision log, so decisions follow rules instead of reactions.

### 1.2 Non-goals (out of scope for v1)
- Account Aggregator, broker APIs, email-inbox fetching. *(CAS PDF import **is** in scope as P2. See §12.)*
- Investment advice or product recommendations. The app computes and displays; it never recommends specific securities.
- Multi-household or cloud hosting. One installation equals one household's data.
- Transaction-level accounting or tax computation (capital gains).

---

## 2. Constraints (from the user — mandatory)

| # | Constraint | How the spec meets it |
|---|---|---|
| C1 | Lightweight, open-source database | **SQLite** (public domain), a single file, no server process |
| C2 | HTML + JavaScript, lightweight, works on many devices | **Vanilla HTML/CSS/JS** front end (no framework, no build step), responsive down to 360 px wide. Back end is **Node.js** (JavaScript) |
| C3 | Runs on a local MacBook; start and stop when needed | `npm start` / Ctrl+C, plus double-click `Start.command` / `Stop.command` scripts |
| C4 | Data persists across start/stop | Data lives in a SQLite file in a data folder **outside the app folder** (default `~/FamilyPortfolioData/`) |
| C5 | Packaged so others can use it | Repository has no personal data. A first-run setup wizard creates the household. Database migrations allow safe upgrades. README written for non-technical users |

### 2.1 Technology choices

| Layer | Choice | Notes |
|---|---|---|
| Runtime | Node.js current LTS (20 or later) | One prerequisite for the user to install |
| Web server | Express | Small, well known. Serves static files and a JSON API |
| Database driver | `better-sqlite3` | Synchronous and fast. Node's built-in `node:sqlite` is acceptable only if it is stable on the target Node LTS |
| Front end | Vanilla HTML5, CSS (flexbox/grid), ES modules | No React, no bundler |
| Charts | Chart.js, **vendored** into `public/vendor/` | No CDN, so the app works fully offline |
| CAS PDF import (P2) | `pdfjs-dist` (Mozilla pdf.js, Apache-2.0) + JS format adapters | See §12 |
| Excel import (P2) | SheetJS (`xlsx`) community build, vendored or an npm dependency | Only for the one-time import of the v2 workbook |
| Tests | Node built-in test runner (`node --test`) | Unit tests for calculations and API tests on a temporary database |

**Dependency rule:** keep runtime npm dependencies to **6 or fewer** (target: `express`, `better-sqlite3`, later `xlsx`, and for CAS import `pdfjs-dist` plus an upload parser if needed). Claude Code must ask before adding any other dependency.

---

## 3. Users and roles

- **Household members** are the people whose money is tracked: Self, Spouse, Child 1, Child 2. The model also supports two pseudo-owners, **Joint** and **Family**.
- **App users** are the adults who open the app. v1 has **no login** when it runs on `127.0.0.1` only. If LAN mode is turned on (P2), a **household PIN** is required (§9.3).
- Minors are members with `is_minor = 1` and a `guardian_member_id`.

---

## 4. Core concepts

1. **Entity vs observation.** An *entity* (a bank account, a holding) is stable. An *observation* (a balance or valuation on a date) is never overwritten. A new date means a new row. This is what makes history possible.
2. **As-of date.** Every screen and calculation runs "as of" a date. The top bar picks a month: the current month runs to today, and an earlier month is shown as at its last day. Update Values keeps an exact date, because statements and passbooks are not always dated at month-end. An entity's value as of date D is its **latest observation on or before D**.
3. **Goal allocation by percentage.** Each bank account or holding is allocated to one or more goals by %. Allocations carry an effective-from date, so moving money between goals keeps its history. Any share not allocated (up to 100%) counts as **Unallocated**.
4. **Snapshot.** A record of every computed metric (net worth, each goal's % funded, etc.) for one calendar month. The current month's snapshot is **open** and refreshes itself whenever data changes. When the month ends it is **frozen** at its last day, and later edits to goals or assumptions **never change it**. A frozen month changes only when the user confirms a refresh. The Journey screen is built from snapshots.
5. **Review session.** A completed monthly, quarterly, annual or event checklist, with notes about decisions. It is normally linked to a month's snapshot.

---

## 5. Data model (SQLite)

Conventions:
- `id INTEGER PRIMARY KEY`.
- Money is stored as `INTEGER` **paise** (₹1 = 100) to avoid floating-point errors. The UI shows rupees.
- Rates are stored as `REAL` fractions (0.06 = 6%). Units are stored as `REAL`.
- Dates are `TEXT` in ISO `YYYY-MM-DD`. `created_at` and `updated_at` are ISO timestamps.
- Soft delete: entities carry `is_active INTEGER NOT NULL DEFAULT 1`. Hard deletes are only allowed for rows that nothing references.
- `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- **Privacy rule:** never store full account, folio, policy or PAN numbers. Only `*_last4` fields exist.

### 5.1 Reference and configuration

```sql
CREATE TABLE schema_version (version INTEGER NOT NULL, applied_at TEXT NOT NULL);

CREATE TABLE household (
  id INTEGER PRIMARY KEY CHECK (id = 1),          -- one row only
  name TEXT NOT NULL,                              -- e.g. "Sharma Family"
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TEXT NOT NULL
);

CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- seeded keys: hybrid_equity_weight=0.5, due_soon_days=45, emergency_months=6,
--              default_inflation=0.06, education_inflation=0.10,
--              backup_keep=20, lan_mode=0, pin_hash='', cash_update_months=6

CREATE TABLE lookup (                              -- replaces the Excel "Lists" sheet
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,                          -- see list below
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  meta TEXT,                                       -- JSON, e.g. {"per_year":4} for frequency
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (category, value)
);
```

Lookup categories and seed values. They match the v2 workbook, and users can edit them:
- `bank_account_type`: Salary, Savings, Current, Fixed Deposit, Recurring Deposit, Sweep-in FD
- `bank_purpose`: Salary, Household, Annual Commitments, Emergency, Investment Transit, Other. ("Annual Commitments" was called "Sinking Fund" before migration 009; the Excel import still accepts the old name.)
- `inv_account_type`: Demat, MF - SoA, MF - Demat, EPF / UAN, PPF, NPS, Sukanya Samriddhi, Post Office, Bonds / RBI Retail, Other
- `instrument`: Equity MF, Index Fund / ETF, Hybrid MF, Debt MF, Liquid / Overnight MF, Direct Equity, Gold ETF / SGB, Bonds / NCD, Fixed Deposit, RD, PPF, EPF, NPS, Sukanya Samriddhi, Physical Gold, Other
- `asset_class`: Equity, Hybrid, Debt, Gold, Cash, Real Estate, Other. **Fixed values**: calculations depend on Equity, Hybrid and Cash, so these three cannot be deleted
- `liquidity`: Same day, 1-3 days, Within a month, At maturity, Locked-in
- `goal_tier`: no longer offered (migration 010 sets it inactive; the rows stay because old snapshots name them). A goal's horizon is worked out instead, see §6.3b
- `goal_priority`: Must-have, Important, Nice-to-have
- `policy_type`: Term Life, Health - Family Floater, Health - Individual, Health - Super Top-up, Personal Accident, Critical Illness, Vehicle, Home, Other
- `commitment_category`: School Fees, School Transport / Books, Subscriptions, Property Tax / Society, Vehicle, Festivals / Gifts, Other
- `frequency` (meta `per_year`): Annual=1, Half-yearly=2, Quarterly=4, Monthly=12, One-time=1
- `liability_type`: Home Loan, Car Loan, Personal Loan, Education Loan, Credit Card, Other

### 5.2 People

```sql
CREATE TABLE member (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,                       -- "Self", "Spouse", or real first names
  kind TEXT NOT NULL CHECK (kind IN ('person','joint','family')),
  relation TEXT,                                   -- Self / Spouse / Child / Parent / Other
  is_minor INTEGER NOT NULL DEFAULT 0,
  guardian_member_id INTEGER REFERENCES member(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
```
No dates of birth or ID numbers are stored.

### 5.3 Bank accounts and balances

```sql
CREATE TABLE bank_account (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  bank_name TEXT NOT NULL,
  account_type TEXT NOT NULL,                      -- lookup bank_account_type
  account_last4 TEXT CHECK (account_last4 IS NULL OR length(account_last4) <= 4),
  purpose TEXT NOT NULL,                           -- lookup bank_purpose
  nominee_registered INTEGER,                      -- 1 / 0 / NULL = unknown
  nominee_name TEXT,
  maturity_date TEXT,                              -- FDs and RDs (migration 007)
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Display label (computed, not stored, server/labels.js): "<owner> - <bank> - <type> - <purpose> - ••<last4>".
-- Screens with their own Owner column leave the owner out.

CREATE TABLE bank_balance (
  id INTEGER PRIMARY KEY,
  bank_account_id INTEGER NOT NULL REFERENCES bank_account(id),
  as_of_date TEXT NOT NULL,
  balance_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (bank_account_id, as_of_date)             -- same date again = update that row
);

-- FR-3a: cash kept outside banks, one row per place (migration 012).
CREATE TABLE cash_place (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  location TEXT NOT NULL,                          -- e.g. "Home safe", "Wallet"
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE cash_balance (
  id INTEGER PRIMARY KEY,
  cash_place_id INTEGER NOT NULL REFERENCES cash_place(id),
  as_of_date TEXT NOT NULL,
  balance_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (cash_place_id, as_of_date)
);
```

### 5.4 Investment accounts, holdings and valuations

```sql
CREATE TABLE investment_account (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  account_type TEXT NOT NULL,                      -- lookup inv_account_type
  provider TEXT NOT NULL,                          -- broker / DP / AMC / RTA / bank
  account_last4 TEXT,
  is_minor_account INTEGER NOT NULL DEFAULT 0,
  guardian_member_id INTEGER REFERENCES member(id),
  nominee_registered INTEGER,
  statement_source TEXT,                           -- e.g. "CDSL CAS", "CAMS/KFintech CAS"
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Display label (computed, not stored): "<owner> | <provider> | <account_type>"

CREATE TABLE holding (
  id INTEGER PRIMARY KEY,
  investment_account_id INTEGER NOT NULL REFERENCES investment_account(id),
  owner_member_id INTEGER NOT NULL REFERENCES member(id),  -- defaults to the account owner
  instrument TEXT NOT NULL,                        -- lookup instrument
  name TEXT NOT NULL,                              -- scheme / security name
  isin TEXT,                                       -- optional; not sensitive
  folio_last4 TEXT,
  asset_class TEXT NOT NULL,                       -- lookup asset_class
  equity_pct REAL,                                 -- 0..1, the user's own equity share (FR-19e, migration 014); null = assumed
  liquidity TEXT,                                  -- lookup liquidity
  maturity_date TEXT,
  valuation_mode TEXT NOT NULL CHECK (valuation_mode IN ('units_price','manual')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  closed_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE holding_valuation (
  id INTEGER PRIMARY KEY,
  holding_id INTEGER NOT NULL REFERENCES holding(id),
  as_of_date TEXT NOT NULL,
  units REAL,                                      -- required when mode = units_price
  price REAL,                                      -- NAV / price in rupees, up to 4 decimals
  value_paise INTEGER NOT NULL,                    -- = round(units*price*100) or the manual value
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','import_xlsx','import_cas')),
  created_at TEXT NOT NULL,
  UNIQUE (holding_id, as_of_date)
);
```
**Closing a holding** (redeemed or sold): set `status='closed'` and `closed_date`, and insert a valuation of 0 on `closed_date`. History before that date is kept.

### 5.5 Goals and allocations

```sql
CREATE TABLE goal (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL,                              -- the horizon label (§6.3b), set by the server on every save
  priority TEXT NOT NULL,                          -- lookup goal_priority
  for_member_id INTEGER REFERENCES member(id),
  cost_mode TEXT NOT NULL DEFAULT 'manual'
      CHECK (cost_mode IN ('manual','annual_commitments','emergency_months')),
  cost_today_paise INTEGER,                        -- used when cost_mode = manual
  monthly_essential_expense_paise INTEGER,         -- used when cost_mode = emergency_months
  target_year INTEGER,                             -- NULL = rolling / current year
  inflation_rate REAL NOT NULL DEFAULT 0.06,
  expected_return REAL NOT NULL DEFAULT 0.10,
  target_equity_pct REAL,                          -- 0..1
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','achieved','abandoned')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE allocation (
  id INTEGER PRIMARY KEY,
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('bank_account','holding','cash_place')),
  asset_id INTEGER NOT NULL,                       -- FK enforced in the app layer by asset_kind
  goal_id INTEGER NOT NULL REFERENCES goal(id),
  pct REAL NOT NULL CHECK (pct > 0 AND pct <= 1),
  effective_from TEXT NOT NULL,
  effective_to TEXT,                               -- NULL = still in force
  created_at TEXT NOT NULL
);
CREATE INDEX ix_alloc_asset ON allocation(asset_kind, asset_id);
```
**Rules**
- For any asset on any date, the sum of `pct` over the allocations in force must be ≤ 1. The API rejects any change that would break this.
- Changing an allocation **ends** the current row (`effective_to = change date − 1 day`) and inserts a new one. Past rows are never edited.
- The UI edits allocations as "this asset: 60% Retirement, 40% Child 1 Education, from 01-Dec-2026".

### 5.6 SIPs, insurance, commitments, liabilities

```sql
CREATE TABLE sip (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  scheme_name TEXT NOT NULL,
  holding_id INTEGER REFERENCES holding(id),
  investment_account_id INTEGER REFERENCES investment_account(id),
  sip_type TEXT NOT NULL DEFAULT 'Mutual Fund',    -- 'Mutual Fund' | 'Stock' (migration 008)
  frequency TEXT NOT NULL DEFAULT 'Monthly',       -- 'Weekly' | 'Monthly'
  instalment_amount_paise INTEGER,                 -- amount per debit, as entered
  monthly_amount_paise INTEGER NOT NULL,           -- derived on save: instalment × (52 or 12) ÷ 12; every formula uses this
  debit_day INTEGER CHECK (debit_day BETWEEN 1 AND 31),          -- monthly SIPs
  debit_weekday INTEGER CHECK (debit_weekday BETWEEN 1 AND 7),   -- weekly SIPs, 1 = Monday
  debit_bank_account_id INTEGER REFERENCES bank_account(id),
  goal_id INTEGER REFERENCES goal(id),
  annual_stepup_pct REAL DEFAULT 0,
  start_date TEXT, end_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE insurance_policy (
  id INTEGER PRIMARY KEY,
  policy_type TEXT NOT NULL,                       -- lookup policy_type
  insurer TEXT, plan_name TEXT, policy_last4 TEXT,
  policyholder_member_id INTEGER REFERENCES member(id),
  members_covered TEXT,                            -- free text, e.g. "Self, Spouse, Children"
  sum_insured_paise INTEGER,
  annual_premium_paise INTEGER,
  premium_payer_member_id INTEGER REFERENCES member(id),
  next_due_date TEXT,
  policy_end_date TEXT,
  nominee TEXT,
  is_employer_cover INTEGER NOT NULL DEFAULT 0,    -- counted in cover totals, not in premiums
  paid_from_bank_account_id INTEGER REFERENCES bank_account(id),  -- FR-19d label, migration 013
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE commitment (                          -- annual / recurring outflows (sinking fund)
  id INTEGER PRIMARY KEY,
  item TEXT NOT NULL,
  category TEXT NOT NULL,                          -- lookup commitment_category
  for_member_id INTEGER REFERENCES member(id),
  payer_member_id INTEGER REFERENCES member(id),
  amount_per_payment_paise INTEGER NOT NULL,
  frequency TEXT NOT NULL,                         -- lookup frequency
  next_due_date TEXT,
  paid_from_bank_account_id INTEGER REFERENCES bank_account(id),  -- FR-19d label, migration 013
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE liability (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  liability_type TEXT NOT NULL,                    -- lookup liability_type
  lender TEXT, account_last4 TEXT,
  sanctioned_paise INTEGER,
  interest_rate REAL,
  emi_paise INTEGER,
  start_date TEXT, end_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE liability_balance (
  id INTEGER PRIMARY KEY,
  liability_id INTEGER NOT NULL REFERENCES liability(id),
  as_of_date TEXT NOT NULL,
  outstanding_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (liability_id, as_of_date)
);
```
**Premium rule (same as v2):** policies with `is_employer_cover = 1` count toward cover totals but **not** toward annual commitments.

### 5.7 Process: reviews, checklists, decisions

```sql
CREATE TABLE checklist_template (
  id INTEGER PRIMARY KEY,
  review_type TEXT NOT NULL CHECK (review_type IN ('monthly','quarterly','annual','event')),
  event_name TEXT,                                 -- for review_type = event
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE review_session (
  id INTEGER PRIMARY KEY,
  review_type TEXT NOT NULL CHECK (review_type IN ('monthly','quarterly','annual','event')),
  event_name TEXT,
  review_date TEXT NOT NULL,
  period_label TEXT,                               -- "2026-11", "2026-Q4", "2027"
  done_by TEXT,                                    -- free text, e.g. "Both"
  notes TEXT,                                      -- what we discussed
  snapshot_id INTEGER REFERENCES snapshot(id),
  created_at TEXT NOT NULL
);

CREATE TABLE review_item (
  id INTEGER PRIMARY KEY,
  review_session_id INTEGER NOT NULL REFERENCES review_session(id),
  label TEXT NOT NULL,                             -- copied from the template at creation (stays frozen)
  is_done INTEGER NOT NULL DEFAULT 0,
  comment TEXT
);

CREATE TABLE decision (                            -- decision journal
  id INTEGER PRIMARY KEY,
  decision_date TEXT NOT NULL,
  title TEXT NOT NULL,                             -- "Raised retirement SIP by ₹5,000"
  rationale TEXT,                                  -- why
  rule_followed TEXT,                              -- e.g. "Bonus split 50/30/20"
  goal_id INTEGER REFERENCES goal(id),
  review_session_id INTEGER REFERENCES review_session(id),
  created_at TEXT NOT NULL
);
```
**Seed checklist templates** (from the desk poster):
- *Monthly:* All SIPs went through · Monthly transfer for annual commitments done · Check insurance "due soon"
- *Quarterly:* Update all values · Check % funded on every goal · Give unallocated money a goal · Check this month's Journey
- *Annual:* Step up SIPs with salary hikes · Revise goal costs (school fees) · Rebalance any goal >5% off equity target · Review term & health cover · Tax planning
- *Event: Job change:* Transfer EPF (don't withdraw) · Confirm no gap in health cover · Update salary account / SIP debit bank
- *Event: Bonus / windfall:* Emergency fund topped up first · Assign remainder to a goal
- *Event: Market falls sharply:* Do not stop SIPs · Check whether rebalancing is triggered
- *Event: Goal within 3 years:* Start shifting that goal from equity to debt

### 5.8 Snapshots (history, frozen)

```sql
CREATE TABLE snapshot (
  id INTEGER PRIMARY KEY,
  as_of_date TEXT NOT NULL UNIQUE,                 -- month-end for frozen months, today for the open month
  month TEXT NOT NULL UNIQUE,                      -- YYYY-MM, one snapshot per month (migration 006)
  is_frozen INTEGER NOT NULL DEFAULT 1,            -- 0 only for the current month
  label TEXT,                                      -- "Nov 2026 quarterly review"
  created_at TEXT NOT NULL
);

CREATE TABLE snapshot_summary (
  snapshot_id INTEGER PRIMARY KEY REFERENCES snapshot(id) ON DELETE CASCADE,
  bank_total_paise INTEGER, investments_total_paise INTEGER,
  liabilities_total_paise INTEGER,
  gross_assets_paise INTEGER, net_worth_paise INTEGER,
  earmarked_paise INTEGER, unallocated_paise INTEGER,
  monthly_sip_paise INTEGER, annual_commitments_paise INTEGER,
  emergency_target_paise INTEGER, emergency_earmarked_paise INTEGER,
  term_cover_paise INTEGER, health_cover_paise INTEGER,
  equity_pct REAL,
  stale_value_paise INTEGER,                       -- value from observations older than 90 days
  cash_in_hand_paise INTEGER                       -- FR-3a; NULL in snapshots taken before migration 012
);

CREATE TABLE snapshot_goal (
  snapshot_id INTEGER NOT NULL REFERENCES snapshot(id) ON DELETE CASCADE,
  goal_id INTEGER NOT NULL,
  goal_name TEXT NOT NULL,                         -- copied: survives a later rename or delete
  tier TEXT, cost_today_paise INTEGER, target_year INTEGER,
  inflation_rate REAL, expected_return REAL, target_equity_pct REAL,
  years_left INTEGER, inflated_target_paise INTEGER,
  earmarked_paise INTEGER, funded_pct REAL,
  projected_paise INTEGER, gap_paise INTEGER,
  sip_needed_paise INTEGER, current_sip_paise INTEGER,
  actual_equity_pct REAL, status TEXT,
  PRIMARY KEY (snapshot_id, goal_id)
);

CREATE TABLE snapshot_breakdown (                  -- by owner and by asset class
  snapshot_id INTEGER NOT NULL REFERENCES snapshot(id) ON DELETE CASCADE,
  dimension TEXT NOT NULL CHECK (dimension IN ('owner','asset_class')),
  key TEXT NOT NULL,                               -- member name or asset class
  value_paise INTEGER NOT NULL,
  PRIMARY KEY (snapshot_id, dimension, key)
);
```
Frozen snapshots are **immutable**. No API edits their rows. A frozen month can only be deleted, or refreshed from current data, after the user confirms. The open month is rebuilt automatically under the same id, so review links survive. A frozen month is shown as **out of date** when a value or goal split dated in or before it is saved after it was frozen. A month with no values dated in it **carries the previous values forward** and is marked so.

### 5.9 Audit log

```sql
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  entity TEXT NOT NULL, entity_id INTEGER,
  action TEXT NOT NULL CHECK (action IN ('create','update','delete','close')),
  changes TEXT                                     -- JSON {field:[old,new]}
);
```
Every write through the API adds an audit row. This is how goal assumption changes are traced.

---

## 6. Calculations (must match the v2 workbook)

All calculations run for a given **as-of date D** (default today) and use observations dated on or before D.

### 6.1 Values
- `holding_value(h, D)` = `value_paise` of the latest `holding_valuation` for h with `as_of_date ≤ D`, else 0. For `units_price` mode, `value = round(units × price × 100)` is computed when the row is saved.
- `bank_value(a, D)` = the latest `bank_balance` on or before D, else 0.
- `cash_value(c, D)` = the latest `cash_balance` on or before D, else 0, for active cash places.
- `liability_value(l, D)` = the latest `liability_balance` on or before D, else 0.
- **Stale flag:** the latest observation is more than 90 days older than D. Cash in hand is never stale; it has its own reminder (FR-40a). The UI highlights stale rows, and the stale total appears on the dashboard.

### 6.2 Allocation and earmarking
- `alloc_pct(asset, goal, D)` = the `pct` of the allocation row in force on D (`effective_from ≤ D` and (`effective_to` is NULL or `≥ D`)).
- `earmarked(goal, D)` = Σ over all active assets of `value(asset, D) × alloc_pct(asset, goal, D)`.
- `unallocated(D)` = gross assets − Σ over all goals of `earmarked`.

### 6.3 Goal metrics (per goal, as of D)
Let `Y = year(D)`.
- `cost_today`:
  - `manual` → `cost_today_paise`
  - `annual_commitments` → Σ over active commitments of `amount × per_year(frequency)` + Σ of `annual_premium` over active, non-employer policies
  - `emergency_months` → `monthly_essential_expense × setting.emergency_months`
- `years_left` = 0 if `target_year` is NULL, else `max(0, target_year − Y)`
- `inflated_target` = `cost_today × (1 + inflation_rate)^years_left`
- `funded_pct` = `earmarked / inflated_target` (0 if the target is 0)
- `projected` = `earmarked × (1 + expected_return)^years_left`
- `gap` = `max(0, inflated_target − projected)`
- `sip_needed`:
  - if `gap = 0` or `years_left = 0` → 0
  - else, with `r = expected_return / 12` and `n = years_left × 12`: `gap × r / ((1+r)^n − 1)`. If `r = 0`, use `gap / n`. (Same as Excel `PMT(r, n, 0, −gap)`.)
- `current_sip` = Σ `monthly_amount` over active SIPs linked to the goal
- `equity_share` of a holding (`equityShareOf` in `calc.js`) = its `equity_pct` if set, else 1 for asset_class Equity, `hybrid_equity_weight` for Hybrid, 0 for anything else. Bank accounts and cash in hand: 0
- `actual_equity_pct` = Σ (earmarked value × `equity_share`) / `earmarked`
- `status`, checked in this order:
  1. `inflated_target = 0` → **Set target**
  2. `projected ≥ inflated_target` → **On track**
  3. `years_left = 0` → **Shortfall – top up now**
  4. `current_sip ≥ sip_needed` → **On track with SIP**
  5. otherwise → **SIP shortfall**
- `equity_drift` = `actual_equity_pct − target_equity_pct`. Flag it when `|drift| > 0.05` (this is the rebalancing rule).

### 6.3b Goal horizon (replaces the hand-picked tier)
The horizon says how far away a goal is. It is worked out, never chosen, by `goalHorizon(goal, Y)` in `calc.js`:

| Goal | Horizon | Suggested equity | Suggested return |
|---|---|---|---|
| `cost_mode = emergency_months` | Safety | 0% | 6% |
| `cost_mode = annual_commitments` | Yearly bills | 0% | 6% |
| `years_left ≤ 3` (`GLIDE_PATH_YEARS`), or no target year | Short term | 10% | 7% |
| `years_left` 4 to 7 | Medium term | 40% | 9% |
| `years_left ≥ 8` | Long term | 60% | 11% |

- The horizon moves as years pass: a goal 8 years away is Long term this year and Medium term next year. Goal metrics return it as `horizon`, and snapshots store it in their `tier` column, so a past month shows the horizon it had then.
- The server sets `goal.tier` to the horizon label on every create and update, and on the Excel import; a `tier` sent by a client is ignored.
- The goal form shows the horizon live under **Target year**. For a **new** goal only, it fills **Target equity %** and **Expected return %** with the suggested values until the user types their own. These are starting points, not advice; editing a goal never changes them.

> **v1.1 (optional):** a "with step-up" toggle that projects SIPs growing by `annual_stepup_pct`. Off by default, so results match Excel.

### 6.4 Dashboard metrics (as of D)
Bank total · Cash in hand (sum of `cash_value`) · Investments total · Liabilities total · Gross assets (bank + cash in hand + investments) · **Net worth = gross assets − liabilities** · Earmarked · Unallocated · Active monthly SIPs · Annual commitments and the monthly sinking-fund amount (÷12) · Saved for annual commitments (`sinking_fund_balance_paise`, FR-19b: the money allocated to active `annual_commitments` goals), shown with the % funded of the first active goal in `annual_commitments` mode (`annual_commitments_goal_funded_pct`, null if none) · Emergency target vs earmarked · Term cover (sum of Term Life) · Health cover (sum of policy types starting "Health") · Next insurance due date (the earliest `next_due_date ≥ D`) · Counts of goals per status · Equity share and the equity vs debt split (FR-19e) · Breakdowns by owner and by asset class (bank balances and cash in hand count as Cash).

### 6.5 Alerts (computed on load)
- Insurance due within `due_soon_days` (45), or overdue
- Commitment due within 45 days
- Equity drift above 5% on any goal
- A goal's `target_year − Y ≤ 3` and `actual_equity_pct > 0.2` (glide-path reminder)
- No values saved in the last 31 days (this month's Journey may be out of date)
- Stale values present
- FR-40a: an active cash place with no amount ("Cash at {place} has no amount yet"), or last counted `cash_update_months` (6) or more months before D ("Cash at {place} was last counted on {date}…"). Due on the same day of the month, or the month's last day when it is shorter
- Nominee missing on any bank or investment account
- A bank account or active holding matures within `due_soon_days` ("Maturing soon"), or has matured and still holds a value ("Matured: renew it or close it"). The date never rolls forward by itself
- A bank account with purpose "Annual Commitments" holds a value but has no allocation to any active goal in `annual_commitments` mode (only when such a goal exists): "… holds money for annual commitments but is not allocated to the {goal} goal"

---

## 7. Functional requirements

Priority: **P1** = MVP, must ship · **P2** = next · **P3** = later

### 7.1 First-run setup (P1)
- **FR-1** If the database is empty, show a setup wizard: household name → members (pre-filled with Self, Spouse, Child 1, Joint, Family, all editable) → optional "load starter goals" (Emergency Fund, Annual Commitments, Child 1 Higher Education, Retirement, with the same defaults as v2) → done.
- **FR-2** The wizard never runs again once a household exists.

### 7.2 Record keeping (P1)
- **FR-3** Create, read, update and soft-delete screens for: Members, Bank Accounts, Investment Accounts, Holdings, Goals, SIPs, Insurance, Commitments, Liabilities, Lookups.
- **FR-3a Cash in hand:** an Accounts → Cash tab lists each place cash is kept (owner, *Kept at*, notes, active) with its latest amount. **Count** records a dated amount; Update Values lists cash places as rows with a Cash badge. Cash in hand counts towards gross assets, the Cash asset class and the Cash in hand tile (shown once a place exists), and can be allocated to goals (`asset_kind = 'cash_place'`, shown as "Cash - {place}"). Deactivated places drop out of every total. On the Journey a cash amount counts as a value like any other: it can start the Journey, and back-dating one marks frozen months out of date.
- **FR-4** Dropdowns come from the `lookup` table and from entity lists (members, goals, accounts).
- **FR-5** Validation: required fields, last4 = up to 4 characters, rates between 0% and 50%, `debit_day` 1–31, dates are valid, money is ≥ 0. Errors show inline next to the field.
- **FR-6** A member, goal or account cannot be deleted while active records reference it. The UI offers "deactivate" instead.

### 7.3 Updating values: the monthly/quarterly workflow (P1, the key screen)
- **FR-7** An **"Update Values"** screen takes one as-of date (default today) and shows **all active bank accounts, holdings and liabilities in one editable grid**, grouped by owner. Columns: name · last value and its date · new units / price **or** new value · computed new value · change.
- **FR-8** One **Save** writes all changed rows as observations for that date, in a single database transaction.
- **FR-9** After saving, the current month's Journey point refreshes itself (FR-14). No prompt.
- **FR-10** Keyboard friendly: Tab moves across, Enter moves down, and the grid works on a phone (stacked cards under 600 px wide).

### 7.4 Goal allocation (P1)
- **FR-11** An **Allocations** screen lists every active asset with its current value and its allocation chips (e.g. "Retirement 60% · Child 1 Edu 40%"), plus the unallocated %.
- **FR-11a** Saving a bank account whose purpose is **Emergency** or **Annual Commitments**, when it is new or its purpose just changed to one of these, allocates it 100% to the first active goal with `cost_mode` `emergency_months` or `annual_commitments` (by sort order). This happens only if the account is active and nothing is allocated from it today. The allocation starts on the account's earliest balance date if it never had an allocation, otherwise today, so past splits are never rewritten. It is audited like any allocation, and the save response carries `notice` ("Saved. Allocated 100% to {goal}"), which the form shows. Nothing happens when no such goal is active. Other purposes are never allocated automatically.
- **FR-12** Editing an allocation asks for an effective-from date (default today) and enforces the ≤100% rule.
- **FR-12a** Several assets can be selected (row checkboxes, "select all shown") and given one split together. Each asset gets the same percentages of its own value, the split replaces each one's split from the effective date, and the change is all or nothing.
- **FR-13** Filters: owner, goal, "unallocated only".

### 7.5 Snapshots and journey (P1)
- **FR-14** **Monthly snapshots**, kept automatically: when the Journey is read and at startup, the app freezes every month that has ended (computed at its last day), adds frozen snapshots for the months since the latest one, and refreshes the open month. Months before the first snapshot, or deleted ones, come back only through **Add missing months**. Refreshing a frozen month needs confirmation and takes a backup first.
- **FR-15** **Journey** screen, one point per month, built from snapshots only:
  - Net worth over time (line), with gross assets and liabilities
  - Asset-class mix over time (stacked area or stacked bar)
  - Each goal's % funded over time (multi-line, one line per goal, with goal filter chips)
  - Owner split over time (stacked bar)
  - Earmarked vs unallocated over time
  - A table of all months: month, status (open, frozen, out of date, no new values), net worth, change since previous (₹ and %), number of goals on track, with Refresh and Delete for frozen months
- **FR-16** Pick any month to view its dashboard, read-only, with its status and "as of {date}".
- **FR-17** Compare two months side by side: summary metrics and each goal's metrics, with differences shown.

### 7.6 Dashboard (P1)
- **FR-18** Shows the §6.4 metrics and §6.5 alerts as of today, with a date picker for live "as of" views. Each tile has a one-line plain-language explanation shown on hover, keyboard focus or tap (`TILE_TIPS` in `views/parts.js`).
- **FR-19** A goals table matching the Excel Goals sheet columns, with colour-coded status (and a text label, not colour alone), and the goal's horizon (§6.3b) in small text under its name. Each column header has a one-line explanation shown the same way (`GOAL_COLUMN_TIPS`).
- **FR-19a** Goals whose `cost_mode = annual_commitments` are left out of the Dashboard goals table, and out of its status counts. They still appear on the Goals page and in snapshots. Instead, an **Annual commitments** table (`annualCommitmentItems` in `calc.js`, returned as `annual_commitments` by `GET /dashboard`) lists one row per active commitment and per active, non-employer policy with a premium. Its columns are item (premiums show policy type and insurer), category, frequency, each payment, a year (`amount × per_year(frequency)`), set aside a month (a year ÷ 12) and next due, with "Overdue" when that date is past. Rows are ordered by next due, and rows with no date come last. A total row matches §6.4's annual commitments. Above the table: the yearly total, the monthly set-aside, and what is saved (FR-19b). Each column header has a one-line explanation (`ANNUAL_COLUMN_TIPS`).
- **FR-19b Saved for annual commitments:** `Σ value(a, D) × (share of a allocated to active goals with cost_mode = annual_commitments)` over every asset (bank accounts of any purpose, holdings, cash in hand), so it equals those goals' earmarked total. `GET /dashboard` returns it as `summary.sinking_fund_balance_paise` with `sinking_fund_basis = 'allocation'`, and the parts as `annual_saved` (`{kind, id, label, pct, saved_paise}`). With no such goal, nothing can be allocated, so bank accounts with purpose "Annual Commitments" count in full (`basis = 'purpose'`). The Dashboard tile and table line and the Cash Commitments summary (`GET /commitments/summary`: `saved_paise`, `saved_basis`, `saved_accounts`) all show this figure; a partly allocated asset is listed with its %. The "not allocated" alert (§6.5) still uses the purpose.
- **FR-19c Covered column:** the Annual commitments table's last column, *Covered?* (`annualCommitmentsCoverage` in `calc.js`, as `coverage` on each `annual_commitments` row). Bills are paid in next-due order. For a bill due on date d: `needed` = every payment due on or before d, counting each bill's next payment plus its later instalments (every `12 ÷ per_year` months) up to D + 12 months; `set_aside` = monthly set-aside (§6.4, annual ÷ 12) × whole months from D to d (0 if overdue); `saved` = FR-19b. Status: *Covered* if needed ≤ saved, *On track* if needed ≤ saved + set_aside, else *Short* by `needed − saved − set_aside`. A bill with no next due date shows *Add a due date*. Each status is a word in a badge, with a tip giving the sums.
- **FR-19e Equity vs debt:** the Dashboard shows how everything owned splits into equity (Σ value × `equity_share`, §6.3) and debt (all the rest: bank balances, cash in hand, gold and property included), so the two add up to gross assets and match the Equity share tile. `/dashboard` returns `equity_debt` = `{equity_paise, debt_paise, rows:[{key, value_paise, equity_paise, debt_paise}], assumed:[{id, name, owner_name, asset_class, value_paise, equity_share}]}`; rows are instruments plus *Bank accounts* and *Cash in hand*. A holding has an optional **Equity share %** (`equity_pct`, migration 014), meant for NPS and hybrid funds. Blank means assumed from the asset class; 0% is a real answer. `assumed` lists instrument NPS and asset class Hybrid holdings left blank, and the card names each with the share used and how to set it. The holding form states what a blank means for the chosen class, and the Holdings list shows each share with an *assumed* badge. The meaning of equity is worded once, in `views/equity.js`. Imports never change `equity_pct`, and a successor holding starts blank. Frozen months keep their figures until refreshed.
- **FR-19d Paid from:** commitments and insurance policies have an optional `paid_from_bank_account_id` (migration 013), chosen from active bank accounts (a deactivated one already set stays, marked "(inactive)"). Lists return `paid_from_label`; each `annual_commitments` row returns `paid_from` = `{id, label, active, in_pool}`, where `in_pool` is whether the account is allocated, even partly, to an active `annual_commitments` goal on D (null when there is no such goal). The Dashboard shows "Paid from {label}" under the item and a *Not in pool* badge when `in_pool` is false. A label only: it changes no saved, earmarked or covered figure. A bank account tagged on an active bill or policy can't be deleted (deactivate instead).
- **FR-20** "Values last updated {date} ({n} days ago)", and an alert when it's more than 31 days.

### 7.7 Reviews and decisions (P1)
- **FR-21** **Start review** → choose monthly, quarterly, annual or event → the checklist is created from the templates → tick items, add comments and notes → optionally link to the snapshot taken in the same session → save.
- **FR-22** **Reviews** screen: a calendar-style list showing which months, quarters and years have a completed review (a visual streak, like the tick boxes on the desk poster).
- **FR-23** **Decision journal:** add a decision (date, title, why, rule followed, goal). Decisions also appear as markers on the Journey net-worth chart.
- **FR-24** Checklist templates can be edited in Settings.

### 7.8 Data safety and portability (P1)
- **FR-25** **Automatic backup** on every server start, and before every import, frozen-month refresh, month delete or "Add missing months" (the open month's automatic refresh only rewrites derived figures, so it takes none): copy the database to `<dataDir>/backups/portfolio-YYYYMMDD-HHmmss.db` (SQLite online backup API) and keep the newest `backup_keep` (20).
- **FR-26** **Export:** (a) a full JSON export of all tables, (b) one CSV per table in a zip, (c) a "download database file" button.
- **FR-27** **Restore:** from a JSON export or a `.db` backup. Validate the file and its schema version, take a backup first, then replace. Confirm with typed text ("RESTORE").

### 7.9 Import from the Excel v2 workbook (P2)
- **FR-28** Upload `Family_Portfolio_Tracker_v2.xlsx` → parse the sheets *Bank Accounts, Investment Accounts, Holdings, SIPs, Insurance, Annual Commitments, Goals, Lists* → preview the mapped rows and any problems → confirm → insert. Each row's balance or valuation is created with its "As Of" date, or the import date if blank. Each row's `Goal` becomes a 100% allocation. Rows whose Notes contain "EXAMPLE" are skipped.
- **FR-29** Mapping problems (an unknown owner or goal name) are listed for the user to fix before import.

### 7.10 Other P2 / P3 items
- **P2 FR-30** LAN mode, so the app works from the family's phones on home Wi-Fi: bind to `0.0.0.0`, **require a PIN** (§9.3), and show the Mac's local URL in Settings. Off by default.
- **P2 FR-31** Monthly cash-flow log: income for each earner, essential expenses, other expenses → savings rate, stored per month and added to snapshots and the Journey screen.
- **P2 FR-32** Printable views (CSS `@media print`) for the Dashboard and Goals, on A4.
- **P2 FR-33** Retirement corpus helper (button "Calculate retirement corpus" on Goals): monthly expense today, years to retirement, years in retirement, inflation and post-retirement return → corpus in today's ₹, which can be copied into the goal's `cost_today`.
- **P2 FR-34** Automated CAS PDF import: FR-35 to FR-41 in §12.

---

## 8. Screens and navigation

Responsive layout: the logo and product name at the top of the side menu (and above the setup and PIN screens), a top bar with the household name (updated as soon as it is saved in Settings) and the as-of date picker. Navigation is a **side menu on wide screens (≥ 900 px)** and a **bottom tab bar plus "More" menu on phones**. Each menu item, phone tab and screen heading carries its brand feature icon (Dashboard: family, Update Values: update-values, Goals: goals, Allocations: allocate, Accounts: accounts, Cash Commitments: commitments, Journey and month views: journey, Reviews: reviews, Import: import, Settings: settings, More: more). Under the side menu, and under the logo on the setup and PIN screens, a line reads "Runs on your computer · No cloud, no sign-up". Empty screens and lists show a large icon, one sentence and, where useful, a link to fix it.

| Screen | Main contents |
|---|---|
| Dashboard | Metric tiles, alerts, goals table, owner and asset-class breakdowns, Print. (Update Values is reached from the menu.) |
| Update Values | Bulk grid (FR-7 to FR-10) |
| Goals | List with metrics; add/edit form; goal detail with its history chart and the assets earmarked to it |
| Allocations | FR-11 to FR-13 |
| Accounts | Tabs: Bank · Investment · Holdings · Liabilities |
| Cash commitments | Tabs: SIPs · Annual commitments · Insurance |
| Journey | FR-15 to FR-17 |
| Reviews | Review list and streak, start review, decision journal |
| Settings | Household, members, lookups, assumptions (settings table), checklist templates, backup / export / restore, LAN mode (P2), about / version |

**UI rules**
- Indian number formatting: `Intl.NumberFormat('en-IN')` (₹12,34,567). Show values in crore and lakh above thresholds on tiles (e.g. ₹1.24 Cr), with full figures in tables.
- Dates are displayed as `dd-MMM-yyyy`.
- Light and dark theme follow the system setting. Text contrast ≥ 4.5:1. Status is never shown by colour alone.
- Real `<button>`, `<label>` and `<input>` elements. Fully usable with the keyboard.
- Touch targets ≥ 44 px. Tables scroll horizontally inside their container on phones.
- No external network requests at all (fonts, CDNs, analytics).
- Branding: the logo mark (`public/icons/mark.svg`), an SVG favicon with a 32 px PNG fallback, an Apple touch icon and a web app manifest (`public/manifest.webmanifest`), so a phone in LAN mode can add the app to its home screen with its icon. The brand guide and source artwork live in `brand/` (`brand/BRAND.md`). Feature icons are copied unchanged to `public/icons/feature/` and drawn with a CSS mask in the text colour, so they follow light and dark mode; they are decorative (`aria-hidden`) and always sit beside words.

---

## 9. Non-functional requirements

### 9.1 Run, start, stop, persistence
- **NFR-1** `npm install` once. `npm start` runs the server at `http://127.0.0.1:4810` (port configurable) and opens the browser.
- **NFR-2** macOS double-click launchers in the repository root:
  - `Start.command`: checks that Node is installed (if not, shows a message linking to nodejs.org), runs `npm install` if `node_modules` is missing, starts the server **in the background**, writes `<dataDir>/app.pid`, opens the browser.
  - `Stop.command`: reads the PID and stops the server gracefully.
  - Graceful shutdown on SIGINT/SIGTERM: close the database (WAL checkpoint), remove the PID file.
- **NFR-3** If the port is already in use, `Start` detects whether it's this app (via `/api/health`) and just opens the browser. Otherwise it reports the conflict.
- **NFR-4** Data directory: `~/FamilyPortfolioData/` by default. It can be overridden with the `FPT_DATA_DIR` environment variable or `config.json`. App updates never touch the data folder.
- **NFR-5** Data must survive stop/start, reboot and app upgrade. *Acceptance test: enter data, stop, start, and the data is identical.*

### 9.2 Performance
- **NFR-6** The dashboard loads in under 500 ms with 10 years of monthly data (about 120 snapshots, 200 holdings, 25,000 valuations).
- **NFR-7** Add indexes on all foreign keys and on `(entity_id, as_of_date)` for the observation tables.

### 9.3 Security and privacy
- **NFR-8** Binds to `127.0.0.1` by default, so the app is not reachable from the network.
- **NFR-9** LAN mode (P2) requires a 4–8 digit PIN stored as a salted hash (`crypto.scrypt`). Sessions use an HttpOnly cookie. Lock out for 5 minutes after 5 wrong attempts.
- **NFR-10** No full account, folio, PAN or policy numbers anywhere. Free-text Notes fields show a hint: "Don't store full account numbers or passwords."
- **NFR-11** The README recommends macOS FileVault. The database file itself is not encrypted in v1 (documented).
- **NFR-12** Parameterised SQL only. Validate input on the server. Escape all output; never put user data into `innerHTML`.
- **NFR-13** No telemetry and no outbound network calls.

### 9.4 Maintainability and portability
- **NFR-14** Schema migrations: numbered SQL files in `server/migrations/` (`001_init.sql`, `002_...`) run in order at startup and recorded in `schema_version`. Back up before migrating.
- **NFR-15** All calculation logic lives in one pure module (`server/calc.js`) with no database access. It is unit-tested and is the only place the formulas exist.
- **NFR-16** Code comments explain the financial meaning of each calculation.

---

## 10. API (JSON over HTTP, all under `/api`)

All money in requests and responses is in **paise (integers)**. The UI converts. Errors return `{ "error": { "code", "message", "fields": {..} } }` with status 400, 404, 409 or 500.

| Method & path | Purpose |
|---|---|
| `GET /health` | `{status:"ok", version, schemaVersion}` |
| `GET/POST/PUT/DELETE /members[/:id]` | Members |
| `GET/POST/PUT/DELETE /bank-accounts[/:id]` | Bank accounts |
| `POST /bank-accounts/:id/balances` · `GET .../balances` | Balance observations |
| `GET/POST/PUT/DELETE /cash-places[/:id]` · `POST/GET /cash-places/:id/balances` | FR-3a cash in hand, same pattern as bank accounts |
| `.../investment-accounts`, `.../holdings`, `.../liabilities` | Same pattern; `POST /holdings/:id/valuations`, `POST /holdings/:id/close` |
| `POST /observations/bulk` | FR-8: `{asOfDate, bank:[{id,balance}], cash:[{id,balance}], holdings:[{id,units,price,value}], liabilities:[{id,outstanding}]}`, in one transaction |
| `GET/POST/PUT/DELETE /goals[/:id]` | Goals. `tier` is set by the server from §6.3b |
| `GET /goals/horizon?cost_mode=&target_year=` | §6.3b for a goal being edited: `{key, label, years_left, suggested_equity_pct, suggested_return}` |
| `GET /allocations?asOf=` · `PUT /allocations/:assetKind/:assetId` | Body `{effectiveFrom, splits:[{goalId,pct}]}`; replaces the splits in force |
| `PUT /allocations/bulk` | Body `{effectiveFrom, assets:[{kind,id}], splits:[{goalId,pct}]}`; same split on every asset, in one transaction |
| `.../sips`, `.../insurance`, `.../commitments` | Create, read, update, delete. The SIP list adds `debit_account_label` (the debit account's full label, owner included, "(inactive)" if closed, null if none); the SIP screen shows it instead of an Owner column |
| `GET /commitments/summary` | Annual commitments split into recurring commitments and insurance premiums (`commitments_paise`, `premiums_paise`, counts, `total_paise`, `monthly_sinking_fund_paise`), plus what is saved: `saved_paise`, `saved_accounts` (active Annual Commitments accounts with label and balance) and `goal_funded_pct`. Optional `asOf`. Premiums come only from the Insurance tab, so a policy must not also be entered as a commitment |
| `GET /dashboard?asOf=YYYY-MM-DD` | All §6.4 metrics, goal metrics, annual commitment rows (FR-19a) and alerts (live) |
| `GET /snapshots` · `GET /snapshots/months` · `GET /snapshots/:id` · `POST /snapshots/:id/refresh?confirm=1` · `POST /snapshots/fill-missing` · `DELETE /snapshots/:id?confirm=1` | Monthly snapshots. Delete refuses the open month |
| `GET /journey` | Monthly series built from snapshots for the charts, with each month's status and any missing months |
| `GET /compare?a=:id&b=:id` | Comparison of two months |
| `.../reviews`, `.../checklist-templates`, `.../decisions` | Process |
| `GET/PUT /settings`, `.../lookups` | Configuration |
| `GET /export/json` · `GET /export/csv` · `GET /export/db` | Export |
| `POST /restore` (multipart) · `POST /backup` | Data safety |
| `POST /import/xlsx/preview` · `POST /import/xlsx/commit` | P2 |
| `/import/cas`, `/import/batches/...`, `/owner-map`, `/isin-map` | P2, see §12.11 |

---

## 11. Packaging and project layout

```
family-portfolio/
├── README.md                 # non-technical install & use guide (macOS first; Windows/Linux notes)
├── CONTRIBUTING.md  SECURITY.md  CODE_OF_CONDUCT.md  CHANGELOG.md
├── LICENSE                   # MIT
├── brand/                    # logo, icons, social preview, brand guide (BRAND.md), launch kit (LAUNCH.md)
├── site/                     # user guide (GitHub Pages)
├── .github/                  # Pages workflow, issue forms, pull request template
├── package.json              # scripts: start, dev, test, backup
├── config.example.json       # { "port": 4810, "dataDir": "~/FamilyPortfolioData", "openBrowser": true }
├── Start.command  Stop.command        # macOS launchers (chmod +x)
├── start.sh  stop.sh                  # Linux; start.bat / stop.bat for Windows (P2)
├── server/
│   ├── index.js              # Express app, startup, shutdown, backup on start
│   ├── db.js                 # connection, pragmas, migration runner
│   ├── calc.js               # PURE calculation module (§6)
│   ├── routes/*.js           # one file per resource
│   ├── services/snapshot.js  # builds snapshot rows using calc.js
│   ├── services/backup.js
│   ├── import/              # CAS import (P2)
│   │   ├── pipeline.js       # steps 1–12 (§12.7)
│   │   ├── extract.js        # pdf.js text extraction (in memory)
│   │   ├── owners.js  match.js  reconcile.js  commit.js  revert.js
│   │   └── adapters/camsKfinDetailed.js, camsKfinSummary.js, nsdl.js, cdsl.js
│   └── migrations/001_init.sql, 002_seed_lookups.sql, 003_seed_checklists.sql
├── public/
│   ├── index.html            # single-page shell
│   ├── manifest.webmanifest  # web app manifest; icons in icons/
│   ├── css/app.css
│   ├── js/app.js             # hash router, fetch wrapper, formatters
│   ├── js/views/*.js         # one module per screen
│   └── vendor/chart.umd.min.js
└── test/
    ├── calc.test.js
    ├── api.test.js
    ├── import/*.test.js       # CAS import tests (§13.2)
    ├── fixtures/cas/          # SYNTHETIC text fixtures only
    └── private/               # git-ignored: optional real statements for local-only tests
```

**Sharing rules**
- The `.gitignore` excludes `config.json`, `node_modules/`, `*.db` and any data folder. The repository ships **no personal data**.
- A **demo mode** (`npm run demo`) starts with a separate demo database at `<dataDir>/demo.db`, filled with made-up sample data, so a new user can explore safely.
- Version shown in Settings → About. The README explains how to upgrade: replace the app folder; data and migrations are handled automatically.

---

## 12. Automated CAS import (P2)

### 12.1 Purpose and scope
Cut manual entry by importing **Consolidated Account Statements (CAS)**, the PDF statements every Indian investor can download free. The import updates holdings and valuations, adds new holdings, and detects redemptions, switches, mergers and ISIN changes, **without ever losing an owner or goal assignment**. Nothing is committed without the user reviewing it.

**Supported statements (v1 of the importer)**

| Code | Statement | Typical source | Contains |
|---|---|---|---|
| `CAMS_KFIN_DETAILED` | MF CAS, detailed (with transactions) | CAMS / KFintech / MF Central | All MF folios across RTAs: folio, scheme, ISIN, holders, opening and closing units, transactions, NAV, valuation |
| `CAMS_KFIN_SUMMARY` | MF CAS, summary | Same | Folio, scheme, ISIN, closing units, NAV, value. **No transactions** |
| `NSDL_CAS` | NSDL consolidated statement | NSDL | Demat holdings (equity, ETFs, bonds, MF in demat) + MF folios; holder names and PAN |
| `CDSL_CAS` | CDSL consolidated statement | CDSL | Same as NSDL, CDSL layout |

**Out of scope:** EPF, PPF, NPS, bank balances, FDs and insurance stay manual (§7.3). Broker contract notes, Account Aggregator, and email inbox fetching are P3.

### 12.2 Design principles
1. **Review before commit.** Parsing creates a *staged batch*. Nothing touches live tables until the user approves.
2. **Never overwrite user decisions.** Imports update units, price, value and status only. Owner, goal allocations, asset class (once confirmed), equity share and notes are never changed by an import.
3. **Never delete.** Holdings that disappear become *Closed*, *Linked* (to a successor) or *Missing*. History stays.
4. **Privacy by design.**
   - The PDF and its password are processed **in memory only**: never written to disk, logs or the database.
   - Full folio, DP/Client IDs and PANs are **never stored**. Matching uses salted SHA-256 hashes (§12.4); display uses `last4`.
5. **Idempotent.** Importing the same file twice changes nothing.
6. **Fail safe.** An unknown or changed layout produces a clear "unrecognised format" error, never partial or garbled data.
7. **History-friendly.** Older statements can be imported to **backfill** the journey, adding observations at past dates.

### 12.3 Technology
- **PDF text extraction:** `pdfjs-dist` (Mozilla pdf.js, Apache-2.0) in Node, with `isEvalSupported: false` and the password passed in memory. It handles password-protected PDFs.
- **Parsing:** pure JavaScript **format adapters** in `server/import/adapters/` (`camsKfinDetailed.js`, `camsKfinSummary.js`, `nsdl.js`, `cdsl.js`). Each exports `detect(text) → confidence` and `parse(pages) → NormalizedStatement`. Statement layouts change over time, so each adapter carries a `layoutVersion` and is unit-tested against fixtures.
- Open-source CAS parsers in other languages may be studied as **references for layout rules**. Do not add a Python runtime; the app stays JavaScript only.
- Update the dependency rule: runtime dependencies **≤ 6** (adds `pdfjs-dist`, and `multer` or similar for uploads if needed). A dev-only dependency for generating test PDFs (e.g. `pdfkit`) is allowed.
- Limits: PDF ≤ 20 MB, ≤ 300 pages, parse timeout 60 s. Reject files that aren't PDFs by checking the file signature.

### 12.4 Matching keys and privacy
- `settings.import_salt`: 32 random bytes, created on first run, unique per installation. It is never exported in CSV; it is included in full JSON/DB backups so that restores keep matching.
- `account_hash` = SHA-256(salt + normalised DP-ID+Client-ID **or** folio number).
- `holding_key` = SHA-256(salt + account identifier + `|` + ISIN). For MF folios without an ISIN, use the AMC scheme code instead of the ISIN.
- `pan_last4` and normalised holder name (upper case, single spaces, titles like MR/MRS/MS removed) are used for owner matching.
- **Linking manual holdings.** The first time an import meets a holding the user had entered by hand, the review step proposes matching it by ISIN + owner + account provider. On approval, `holding_key` is written to that holding, and later imports match automatically.

### 12.5 Normalised statement (adapter output)

```js
NormalizedStatement = {
  format: 'CAMS_KFIN_DETAILED' | 'CAMS_KFIN_SUMMARY' | 'NSDL_CAS' | 'CDSL_CAS',
  layoutVersion: 'string',
  statementDate: 'YYYY-MM-DD',          // valuation date used for observations
  periodFrom: 'YYYY-MM-DD' | null, periodTo: 'YYYY-MM-DD' | null,
  investors: [{ name, panLast4 }],      // statement-level holders
  accounts: [{
    kind: 'demat' | 'folio',
    identifier: 'full id (memory only, hashed before storage)',
    last4, provider,                    // DP name / AMC name
    holders: [{ name, panLast4, role: 'first'|'second'|'third'|'guardian' }],
    isMinor: boolean,
    holdings: [{
      isin, schemeCode, name, instrumentHint,   // e.g. 'Equity MF', 'Direct Equity', 'ETF'
      units, price, value,                      // value in rupees as printed
      transactions: [{ date, type, units, amount, price, balanceUnits, description }]
    }]
  }],
  warnings: ['string']                  // e.g. "Valuation missing for 1 scheme"
}
```
Transaction `type` values: `PURCHASE`, `SIP`, `REDEMPTION`, `SWITCH_IN`, `SWITCH_OUT`, `DIVIDEND_PAYOUT`, `DIVIDEND_REINVEST`, `MERGER_IN`, `MERGER_OUT`, `BONUS`, `SPLIT`, `TRANSFER_IN`, `TRANSFER_OUT`, `STAMP_DUTY`, `STT`, `OTHER`. Unknown descriptions map to `OTHER` and add a warning.

**Cross-checks the adapter must run, otherwise it emits warnings:**
- `units × price ≈ value` within ₹1 or 0.1%.
- For detailed CAS: `opening units + Σ transaction units = closing units` per scheme, within 0.001.
- The statement's total value, if printed, equals Σ holding values within ₹1.

### 12.6 Data model additions (migration `004_cas_import.sql`)

```sql
ALTER TABLE investment_account ADD COLUMN account_hash TEXT;
CREATE UNIQUE INDEX ux_inv_account_hash ON investment_account(account_hash) WHERE account_hash IS NOT NULL;

ALTER TABLE holding ADD COLUMN holding_key TEXT;
ALTER TABLE holding ADD COLUMN successor_holding_id INTEGER REFERENCES holding(id);
ALTER TABLE holding ADD COLUMN missing_since TEXT;          -- set while "Missing"
ALTER TABLE holding ADD COLUMN classification_confirmed INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX ux_holding_key ON holding(holding_key) WHERE holding_key IS NOT NULL;
-- holding.status gains 'linked' (closed because it moved to a successor):
--   rebuild the CHECK as ('active','closed','linked') via the standard SQLite table-rebuild pattern.

ALTER TABLE holding_valuation ADD COLUMN import_batch_id INTEGER REFERENCES import_batch(id);

CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_sha256 TEXT NOT NULL UNIQUE,                 -- duplicate-file guard
  format TEXT NOT NULL, layout_version TEXT,
  statement_date TEXT NOT NULL, period_from TEXT, period_to TEXT,
  investor_summary TEXT,                            -- e.g. "ASHA V… (PAN …234F)"
  status TEXT NOT NULL CHECK (status IN ('staged','committed','discarded','failed','reverted')),
  counts TEXT,                                      -- JSON {accounts, holdings, new, updated, closed, linked, missing}
  warnings TEXT,                                    -- JSON array
  override_incomplete INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, committed_at TEXT, reverted_at TEXT
);

CREATE TABLE import_record (                        -- staged, normalised rows (no full identifiers)
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  account_hash TEXT NOT NULL, account_last4 TEXT, provider TEXT, account_kind TEXT,
  holders TEXT,                                     -- JSON [{name, panLast4, role}]
  is_minor INTEGER NOT NULL DEFAULT 0,
  holding_key TEXT NOT NULL, isin TEXT, scheme_code TEXT, name TEXT, instrument_hint TEXT,
  units REAL, price REAL, value_paise INTEGER,
  transactions TEXT,                                -- JSON array (detailed CAS)
  resolved_member_id INTEGER REFERENCES member(id), -- NULL = unmapped
  matched_holding_id INTEGER REFERENCES holding(id),
  action TEXT CHECK (action IN ('update','create','skip'))
);

CREATE TABLE import_review_item (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN
    ('unmapped_owner','new_holding','link_manual','close','link_successor','merge','demerge',
     'missing','possible_redemption','value_conflict','classification','backfill_close')),  -- backfill_close added by migration 011
  old_holding_ids TEXT,                             -- JSON array of holding ids
  import_record_ids TEXT,                           -- JSON array
  proposal TEXT NOT NULL,                           -- JSON details shown to the user
  reason TEXT NOT NULL,                             -- plain-English explanation
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','rejected')),
  decided_at TEXT
);

CREATE TABLE owner_map (
  id INTEGER PRIMARY KEY,
  match_type TEXT NOT NULL CHECK (match_type IN ('account','pan','name')),
  match_value TEXT NOT NULL,                        -- account_hash | pan_last4+'|'+normalised name | normalised name
  member_id INTEGER NOT NULL REFERENCES member(id),
  note TEXT, created_at TEXT NOT NULL,
  UNIQUE (match_type, match_value)
);

CREATE TABLE isin_map (
  id INTEGER PRIMARY KEY,
  old_isin TEXT NOT NULL, new_isin TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  units_ratio REAL,                                 -- new units per old unit (e.g. 5 for a 1:5 split)
  reason TEXT,                                      -- split / merger / face-value change / amalgamation
  source TEXT NOT NULL CHECK (source IN ('user','import_confirmed')),
  created_at TEXT NOT NULL,
  UNIQUE (old_isin, new_isin)
);

CREATE TABLE holding_transaction (                  -- from detailed CAS; enables XIRR later (P3)
  id INTEGER PRIMARY KEY,
  holding_id INTEGER NOT NULL REFERENCES holding(id),
  txn_date TEXT NOT NULL, txn_type TEXT NOT NULL,
  units REAL, amount_paise INTEGER, price REAL, balance_units REAL,
  description TEXT,
  import_batch_id INTEGER REFERENCES import_batch(id),
  UNIQUE (holding_id, txn_date, txn_type, units, amount_paise)
);
```

### 12.7 Import pipeline

```
Upload PDF + password  →  1 Validate & hash file  →  2 Extract text (memory)  →  3 Detect format
→ 4 Parse with adapter + cross-checks  →  5 Resolve owners  →  6 Match holdings
→ 7 Reconcile (missing / new / changed)  →  8 Stage batch + review items
→ 9 User reviews & decides  →  10 Backup  →  11 Commit (one transaction)  →  12 Offer snapshot
```

**Step 1, validate:** check the PDF signature, size and page limits. Compute `file_sha256`. If a batch with this hash is `committed` or `staged`, stop with *"This statement was already imported on {date}"*.

**Step 2, extract:** a wrong password gives the error *"Incorrect password"*, nothing is stored, and the password field is cleared. The password is never logged or kept after the request ends.

**Step 3, detect:** run every adapter's `detect()`. If the highest confidence is below 0.8 → error *"Unrecognised statement format"* with the list of supported formats.

**Step 4, parse:** cross-check failures become batch warnings shown at the top of the review. They don't block the import, but they are recorded.

**Step 5, resolve owners.** Rules are tried in priority order, and the first match wins:
1. `owner_map` with `match_type='account'` on `account_hash`. This is the most reliable rule, and **mandatory for minor accounts**.
2. **Minor account:** if `isMinor` or a guardian is present, PAN rules are **skipped**, because the guardian's PAN would assign the account to the wrong person. With no account rule, the record becomes an `unmapped_owner` review item, pre-suggesting a minor member.
3. `owner_map` with `match_type='pan'` on the first holder's `pan_last4|name`.
4. `owner_map` with `match_type='name'` on the first holder's normalised name.
5. **Joint holdings** (more than one holder): default to the first holder's member. The review item lets the user choose "Joint" and remember that per account.
6. No match → an `unmapped_owner` review item. **Commit stays blocked until every unmapped owner is resolved.** Resolving offers *"Remember this for future imports"*, which creates an `owner_map` row (default: on).

**Step 6, match holdings** (each `import_record`):
- `holding_key` matches an existing holding → `action='update'`.
- No key match, but an **active holding with no key** has the same ISIN, owner and account provider → a `link_manual` review item (*"Is this your manually entered '{name}'?"*). Approve → that holding gets the key and an update. Reject → a new holding is created.
- Otherwise → `action='create'` with a `new_holding` review item, and a `classification` item if the instrument or asset class can't be inferred with confidence.
  - **Inference hints** (always shown to the user to confirm): ISIN prefix `INF` → mutual fund unit; `INE` → Indian security (equity unless the name or hint says bond/debenture); scheme names containing *Liquid/Overnight/Money Market* → Liquid MF / Cash-like Debt; *Gilt/Bond/Debt/Income/Corporate/Banking & PSU* → Debt; *Hybrid/Balanced/Equity Savings/Multi Asset/Arbitrage* → Hybrid; *Gold* → Gold; *Index/ETF/Nifty/Sensex* → Index Fund / ETF.
  - The confirmed classification is stored on the holding and reused for the same ISIN.
- The investment account is found by `account_hash`. If none exists, a new `investment_account` is created in staging with `account_type` inferred (folio → "MF - SoA", demat → "Demat") and `statement_source` = the format.

**Step 7, reconcile missing holdings.** This is the core of the "ISIN no longer in CAS" problem.
- **Scope rule:** only holdings **in scope for this statement** are considered. In scope means the holding's account `account_hash` appears in this statement, **or** the holding's owner is one of the statement's investors **and** its account's `statement_source` is the same format family. *(Importing your own CAS must never flag your spouse's holdings, EPF, PPF or bank accounts as missing.)*
- For each in-scope active holding whose key is **absent** from the statement, apply these rules in order:

| # | Evidence | Proposed action | Review item |
|---|---|---|---|
| R1 | Detailed CAS: transactions show closing units = 0 via `REDEMPTION` / `TRANSFER_OUT` | **Close** on the last transaction date. Record proceeds in `proposal` | `close` |
| R2 | `isin_map` has old → new and the new ISIN is in this statement (same account) | **Link to successor** (auto-approved, because the rule was already confirmed once) | `link_successor` (pre-approved) |
| R3 | `SWITCH_OUT` from this holding, and a `SWITCH_IN` to a holding in this statement, same owner, same date ±3 days, amount within 2% | **Link to successor** | `link_successor` |
| R4 | `MERGER_OUT` / scheme closure, and `MERGER_IN` to a holding on the same date | **Merge** (one or many old → one new) | `merge` |
| R5 | A new key in the same account and owner whose value is within 5% of the missing holding's last value × `units_ratio` (if known) | **Possible successor**; on approval also offers *"Save as ISIN change"* → `isin_map` | `link_successor` |
| R6 | Summary CAS (no transactions), no match | **Possible redemption**: user chooses Close (with date) or Mark missing | `possible_redemption` |
| R7 | Nothing explains it | **Mark missing**: keep the last value, set `missing_since`, count as stale | `missing` |

- **Demerger / segregated portfolio:** a holding that is still present but has a **new** ISIN in the same account with a `DEMERGER`/`SEGREGATION`-style description or zero cost → a `demerge` item linking the new holding to the parent (no closing).
- **Backfill close (FR-36a):** when a statement creates a holding (no existing key, not linked to a manual holding or explained by a link, merge or demerge), the app looks for the earliest **later committed** statement (status `committed`, later `statement_date`) that covers it: one with a record in the same account (`account_hash`), or, for a holding in the owner's own name, one of the same statement family (MF or demat) with a record in that owner's own name. If that statement does not list the holding with units, a `backfill_close` item proposes closing it on that statement's date. The item is approved by default, never blocks commit, and can be rejected (the holding stays active) or given an earlier closing date, which must be after this statement's date. Without it, a fund sold before the later statement would keep its old value in every later month.
- **Incomplete-statement guard:** if **more than 30%** of in-scope holdings (by count **or** value) are missing, flag the batch *"This statement looks incomplete: check the date range, the PAN, or whether it's the right file."* Commit then requires an explicit *"I understand, import anyway"* (`override_incomplete = 1`).

**Step 8, value conflicts.** If an observation already exists for the holding on `statement_date` with `source='manual'` and a different value → a `value_conflict` item (keep manual / use CAS; default: use CAS).

**Step 9, review UI:** see §12.9.

**Step 10, backup:** an automatic database backup is taken before commit (FR-25).

**Step 11, commit (one transaction):**
- Create new investment accounts and holdings (status `active`, classification as confirmed). **New holdings have no allocation**, so they show as *Unallocated* until the user assigns them.
- Insert or update `holding_valuation` at `statement_date` with `source='import_cas'` and `import_batch_id`. *Backfill:* if `statement_date` is older than the holding's latest observation, still insert. History gains a point and current values are unaffected.
- Insert `holding_transaction` rows, ignoring duplicates through the UNIQUE constraint.
- Apply the approved review items:
  - **Close:** `status='closed'`, `closed_date`, value 0 on that date.
  - **Backfill close:** the holding created by this batch is closed the same way on the chosen date (default: the later statement's date). Revert removes it with the rest of the batch.
  - **Link successor (one → one):** old `status='linked'`, `successor_holding_id`, value 0 on the link date. **Allocations carry over:** every allocation of the old holding in force is ended the day before the link date, and the same goal/pct rows start on the new holding from the link date. If the new holding already has allocations, show both and ask which wins (default: the old holding's).
  - **Merge (many → one):** new pct per goal = Σ(old value × old pct for that goal) ÷ Σ(old values), using each old holding's last value before the merger; anything left over stays unallocated. *Example: A ₹6L 100% Retirement + B ₹4L 100% Child 1 Edu → new holding 60% Retirement, 40% Child 1 Edu.*
  - **Demerge (one → many):** each new holding takes over the parent's allocation percentages.
  - **Missing:** set `missing_since` (cleared automatically if the key reappears in a later import).
  - **Approved "save as ISIN change"** → insert `isin_map` (`source='import_confirmed'`).
- Write `audit_log` entries and set the batch to `committed` with its counts.

**Step 12:** the Journey updates itself. The statement's month refreshes if it is the open month, otherwise it shows as out of date until the user refreshes it.

### 12.8 Undo
- **FR-41** *Revert batch* is available for the **most recent committed batch** that no later batch or manual edit depends on. It deletes the valuations and transactions tagged with the batch, deletes holdings and accounts the batch created (if nothing else references them), undoes the status changes and allocation carry-overs recorded in the audit log, and marks the batch `reverted`.
- If revert isn't possible, the UI offers to restore the pre-import backup instead.

### 12.9 Functional requirements and UI

- **FR-35 Import screen** (menu: *Import*). Upload one or more PDFs, each with its own password field (`type=password`, `autocomplete=off`). A helper text explains where to download each CAS. Batches are processed one at a time.
- **FR-36 Review screen** per batch:
  - **Header:** format, statement date, investors (name + PAN last 4), totals, warnings.
  - **Tabs with counts:** *Owners to map* · *New holdings* · *Updates* (old value → new value, change) · *Changes & closures* (close / backfill close / link / merge / demerge / missing / possible redemption) · *Conflicts* · *Warnings*.
  - Every item shows the **reason in plain English** (e.g. *"Switch-out of ₹2,00,000 on 12-Oct matched a switch-in to Fund B on the same day"*) and Approve/Reject buttons.
  - "Approve all safe items" approves only `update`, `link_successor` with a pre-approved rule, and `new_holding` with a confident classification. It never approves closes, merges or missing.
  - The **Commit** button stays disabled until there are no `unmapped_owner` items left and no items pending in *Changes & closures* or *Conflicts*. A plain summary of what will happen appears before commit.
- **FR-37 Import history:** the list of batches (date, file name, format, statement date, status, counts) with View, Discard (if staged) and Revert (FR-41).
- **FR-38 Mappings in Settings:** view and edit `owner_map` (showing account last4/provider, never the hash) and `isin_map`. Add an ISIN change by hand.
- **FR-39 Holdings screen:** badges for *Imported* / *Manual*, *Missing since {date}*, *Linked → {successor}*. Filter: "Missing only".
- **FR-40 Dashboard alerts:** *"{n} holdings missing from latest statements"*, *"{n} new holdings not allocated to a goal"*, *"Last CAS import {n} days ago"* (shown after 45 days).
- **FR-40a Cash reminder:** Settings → *Remind me to count cash every (months)* (`cash_update_months`, whole number 1–60, default 6). Update Values marks a cash row *count due* when the reminder applies (§6.5).

### 12.10 Typical scenarios (user journeys)

| # | Scenario | What happens |
|---|---|---|
| S1 | **First import** of your own MF CAS after manually entering holdings | Owner prompts appear once (remembered). Manual holdings get `link_manual` prompts. Unknown funds → New holdings (unallocated). Commit → snapshot |
| S2 | **Monthly routine:** both spouses' CAS imported one after the other | No prompts except genuinely new funds. Each import touches only its own scope. Both update the same open month |
| S3 | **Child's minor demat** appears in your NSDL CAS | PAN rules skipped. You map the account to Child 1 once. Future imports go to Child 1 automatically |
| S4 | **Joint folio** with spouse as second holder | Defaults to the first holder. You can choose Joint once and remember it for that account |
| S5 | **You sold a fund fully** | Detailed CAS shows a redemption → Close proposed. You approve. Its goal's earmarked value drops, and the proceeds show up when you update your bank balance |
| S6 | **Switch** Fund A → Fund B | Linked. B takes over A's goal split, so nothing goes unallocated |
| S7 | **AMC merges** two schemes you had for different goals | Merge proposal with a weighted goal split (60/40 example) for you to confirm |
| S8 | **Stock split / ISIN change** | First time: R5 suggests a successor and you approve "save as ISIN change". Later: applied automatically through `isin_map` |
| S9 | **Wrong file** (old period, or a different PAN's CAS) | Incomplete-statement guard fires, or owner prompts look unfamiliar. You discard the batch; nothing changes |
| S10 | **Backfill history:** import CAS statements for each past quarter since 2016 | Observations added at past dates. "Add missing months" then creates the back-dated months, and the Journey screen shows the full history |
| S11 | **Summary CAS** with a fund missing | Possible-redemption prompt: you choose Close (with date) or Missing |
| S12 | **Statement layout changed** by the RTA | "Unrecognised format" error or cross-check warnings. Nothing committed. Adapter updated in a later release |

### 12.11 API additions

| Method & path | Purpose |
|---|---|
| `POST /import/cas` (multipart: `file`, `password`) | Steps 1–8 → `{batchId, summary, reviewCounts}`. The password is never echoed back |
| `GET /import/batches` · `GET /import/batches/:id` | History and details (records + review items) |
| `PUT /import/batches/:id/items/:itemId` `{decision, options}` | Decide one item (e.g. owner chosen, remember flag, close date) |
| `POST /import/batches/:id/approve-safe` | FR-36 bulk approve |
| `POST /import/batches/:id/commit` `{overrideIncomplete?}` | Steps 10–11 |
| `DELETE /import/batches/:id` | Discard a staged batch |
| `POST /import/batches/:id/revert` | FR-41 |
| `GET/POST/PUT/DELETE /owner-map`, `/isin-map` | Mappings |

### 12.12 Testing approach
- **No real statements in the repository, ever.** Fixtures are **synthetic**: made-up names, PAN-like strings such as `ABCDE1234F`, and invented folios.
- Two fixture layers:
  1. **Text fixtures** (`test/fixtures/cas/*.txt`): page text in each format's layout, for adapter unit tests.
  2. **PDF fixtures** generated at test time with a dev dependency (e.g. `pdfkit`), including a **password-protected** one, for end-to-end tests.
- **Private local tests (optional):** `test/private/` (git-ignored) can hold the user's real CAS PDFs with an `expected.json` (totals, counts). `npm run test:private` runs them, and passwords come from an environment variable. These never run in CI or get shared.
- Every adapter has golden tests: a fixture → the exact expected `NormalizedStatement` JSON.

---

## 13. Acceptance tests (minimum)

### 13.1 Core (P1)

Use a fixed date of **D = 2026-11-10** in tests.

| # | Test | Expected |
|---|---|---|
| AT-1 | Goal "Car Replacement": cost ₹12,00,000, target 2031, inflation 6%, return 8%, earmarked 0, no SIP | years_left 5 · inflated ₹16,05,871 · SIP needed ₹21,855/month (±₹1) · status "SIP shortfall" |
| AT-2 | Holding: 1,250.5 units × NAV 245.30, allocated 100% to Retirement | value ₹3,06,747.65 · Retirement earmarked = the same |
| AT-3 | Commitment ₹60,000 quarterly + a non-employer policy premium ₹30,000; Annual Commitments goal in `annual_commitments` mode | cost_today ₹2,70,000 · monthly sinking fund ₹22,500 |
| AT-4 | Allocate one holding 60% to A and 50% to B on the same date | 409 rejected |
| AT-5 | Change an allocation on 01-Dec-2026 | old row ends 30-Nov-2026; dashboard as of 15-Nov uses the old split, as of 15-Dec the new one |
| AT-6 | Let a month end, then change the goal's inflation | the frozen month's values are unchanged; the open month and the live dashboard change |
| AT-7 | Valuations on 01-Oct and 01-Nov; dashboard as of 15-Oct | uses the 01-Oct value |
| AT-8 | Enter data → `Stop.command` → `Start.command` | all data present; a backup file was created on start |
| AT-9 | Health policy next due 20-Mar-2027, D = 2027-02-10 | "Due soon" alert (within 45 days) |
| AT-10 | Phone width 375 px | every screen usable with no page-level horizontal scroll; Update Values shows stacked cards |
| AT-11 | Fresh install | setup wizard runs; after it, it never shows again |
| AT-12 | Export JSON → restore into an empty database | identical row counts and dashboard figures |
| AT-13 | Add *Home safe* and *Wallet* under Accounts → Cash, count them, allocate half of one | both appear on Update Values; Cash in hand, Gross assets and the Cash asset class include them; earmarked rises by half. 6 months after a count the Dashboard shows the cash alert; set the reminder to 12 months and it goes |


### 13.2 CAS import (P2)

Fixtures are synthetic (§12.12). "Self" = PAN-like `ABCDE1234F` → last4 `234F`; "Spouse" = `PQRSX5678K`. Statement date **2026-10-31** unless stated.

**Parsing and file handling**

| # | Test | Expected |
|---|---|---|
| CT-1 | Detailed MF CAS fixture: 3 folios, 5 schemes, transactions | `format=CAMS_KFIN_DETAILED`; 5 holdings with correct ISIN, units, NAV and value; `statementDate` 2026-10-31; golden JSON matches exactly |
| CT-2 | Summary MF CAS fixture | `CAMS_KFIN_SUMMARY`; holdings parsed; `transactions` empty |
| CT-3 | NSDL and CDSL fixtures with demat equity, an ETF and MF folios | correct format detected; demat accounts with DP name and last4; holdings and MF sections both parsed |
| CT-4 | Password-protected generated PDF, correct password | parsed. Password absent from the DB, logs and API responses (search test) |
| CT-5 | Same PDF, wrong password | 400 "Incorrect password"; no batch row; nothing written |
| CT-6 | A non-CAS PDF (e.g. an invoice) | 400 "Unrecognised statement format"; no batch |
| CT-7 | A `.jpg` renamed to `.pdf` / a 25 MB PDF | rejected by signature / size check |
| CT-8 | Import the same file twice | second attempt → 409 "already imported on {date}"; database unchanged |
| CT-9 | Fixture where `units × NAV ≠ value` for one scheme | batch warning lists that scheme; the import can still be committed |
| CT-10 | Detailed CAS where opening + transactions ≠ closing units | warning for that scheme |

**Owner resolution**

| # | Test | Expected |
|---|---|---|
| CT-11 | First import, no `owner_map` | `unmapped_owner` items for each holder; commit blocked (409) |
| CT-12 | Resolve the owner with "remember" on; import the next month's CAS | auto-mapped by `pan` rule; no owner items |
| CT-13 | Minor folio (guardian = Self's PAN) | PAN rule **not** applied; `unmapped_owner` suggesting the minor member; after mapping, an `account` rule exists and the next import maps to Child 1 |
| CT-14 | Joint folio Self + Spouse, user picks Joint + remember | account rule → Joint; later imports go to Joint |
| CT-15 | Holder name with a title/extra spaces ("Mr.  Asha  V") | normalised; matches the `name` rule for "ASHA V" |

**Matching and updates**

| # | Test | Expected |
|---|---|---|
| CT-16 | Existing imported holding (same key), new units/NAV | valuation inserted at 2026-10-31 with `source=import_cas`; **owner, allocations, asset class and notes unchanged** |
| CT-17 | Manually entered holding, same ISIN/owner/provider, no key | `link_manual` item; approve → key written to that holding; no duplicate holding created |
| CT-18 | Reject `link_manual` | a separate new holding is created |
| CT-19 | A fund not in the database | new holding, **unallocated**; Dashboard "unallocated" goes up by its value; alert "1 new holding not allocated" |
| CT-20 | Scheme "XYZ Liquid Fund – Direct Growth", ISIN `INF…` | classification suggestion: Liquid / Overnight MF, Debt; user confirms; next import of the same ISIN needs no confirmation |
| CT-21 | Manual valuation exists on 2026-10-31 with a different value | `value_conflict` item; choosing "use CAS" replaces the value; "keep manual" leaves it |
| CT-22 | Database contents after commit | no full folio, DP/Client ID or PAN anywhere (search test for the fixture's full identifiers across every table and the export) |

**Reconciliation (missing / changed ISIN)**

| # | Test | Expected |
|---|---|---|
| CT-23 | Fund fully redeemed on 15-Oct (detailed CAS) | `close` item; approve → status closed, closed_date 15-Oct, value 0 at 15-Oct; the goal's earmarked value drops; earlier history intact |
| CT-24 | Switch Fund A → Fund B on 12-Oct, ₹2,00,000 (out) / ₹1,99,800 (in) | `link_successor`; approve → A `linked` with successor B; A's allocation (e.g. 100% Retirement) ended 11-Oct and started on B from 12-Oct |
| CT-25 | Merger: A (last value ₹6,00,000, 100% Retirement) + B (₹4,00,000, 100% Child 1 Edu) → C | `merge`; approve → C allocated 60% Retirement, 40% Child 1 Edu; A and B `linked` → C |
| CT-26 | `isin_map` holds old→new with ratio 5; new ISIN present in the same account | auto-linked (pre-approved item); allocations carried over; no question asked |
| CT-27 | ISIN change with no `isin_map` entry, new key's value within 5% | `link_successor` suggestion with "save as ISIN change"; approve both → `isin_map` row created (`import_confirmed`) |
| CT-28 | Demerger: parent still present, new ISIN with zero cost | `demerge`; approve → new holding takes over the parent's allocation %; parent stays active |
| CT-29 | A holding missing with no explanation (detailed CAS) | `missing` item; approve → `missing_since` = statement date; value kept; counted in stale total; dashboard alert |
| CT-30 | The missing holding reappears in a later import | `missing_since` cleared automatically; new valuation added |
| CT-31 | Summary CAS, holding missing | `possible_redemption`; choosing Close asks for a date; choosing Missing behaves like CT-29 |
| CT-32 | Import **Self's** CAS while Spouse's holdings, EPF, PPF and bank accounts exist | **none** of Spouse's holdings or the manual instruments appear as missing (scope rule) |
| CT-33 | Statement where 40% of in-scope holdings are absent | batch flagged incomplete; commit without override → 409; with `overrideIncomplete` → allowed |

**Commit, history, undo**

| # | Test | Expected |
|---|---|---|
| CT-34 | Commit | backup file created first; everything in one transaction (a forced error mid-commit leaves the DB unchanged) |
| CT-35 | Import a CAS dated 2025-03-31 when a holding's latest value is 2026-10-31 | observation inserted at 2025-03-31; dashboard "today" unchanged; dashboard as of 2025-04-01 uses the imported value; "Add missing months" creates March 2025 with the imported value |
| CT-36 | Import 4 quarterly CAS fixtures (backfill), then add missing months | the Journey shows every month in order, with the 4 quarter-ends among them |
| CT-37 | Revert the latest batch | its valuations, transactions and created holdings/accounts removed; closes, links and allocation carry-overs undone; batch `reverted`; dashboard equals the pre-import figures |
| CT-38 | Try to revert an older batch when a newer one depends on it | refused with a message; restore-from-backup offered |
| CT-39 | Detailed CAS imported twice for consecutive months with overlapping transactions | no duplicate `holding_transaction` rows |
| CT-41 | Import a statement, then an older one that lists a fund the newer one does not | a `backfill_close` item, approved by default, closes the fund on the newer statement's date (or a chosen later-than-statement date); today's totals are unchanged and the past includes the fund. Rejecting keeps it active; a statement newer than all others never raises it |
| CT-40 | "Approve all safe items" | approves only updates, pre-approved links and confident new holdings; closes, merges, missing and conflicts stay pending |

**Performance and robustness**

| # | Test | Expected |
|---|---|---|
| CT-41 | 60-page detailed CAS with 40 folios on the reference MacBook | staging completes in under 15 s; review screen loads in under 1 s |
| CT-42 | Parse timeout (adapter in an endless loop, simulated) | stopped at 60 s with an error; no batch left in a broken state |

---

## 14. Build order for Claude Code

1. Project scaffold, `db.js` with migrations, `001_init.sql` (all of §5) and the seeds.
2. `calc.js` plus `calc.test.js` (AT-1 to AT-3, AT-5, AT-7). **Get the maths right before building any UI.**
3. API routes for create/read/update/delete and observations, plus `api.test.js`.
4. Front-end shell: router, layout, formatters. Then the screens in this order: Settings/Members → Accounts → Goals → Allocations → Update Values → Dashboard.
5. Snapshots, then the Journey screen and charts.
6. Reviews, checklists and the decision journal.
7. Backup, export and restore; the Start/Stop launchers; the README; demo mode.
8. P2 items only after the P1 acceptance tests pass.
9. **CAS import (§12), in this order:** migration 004 → `extract.js` + password handling → one adapter (`CAMS_KFIN_DETAILED`) with golden tests → owner resolution → holding matching → reconciliation rules R1–R7 → staging + review API → review UI → commit + allocation carry-over → revert → remaining adapters (summary, NSDL, CDSL). CT tests (§13.2) must pass at each step.

**Working rules for Claude Code**
- Ask before adding dependencies, changing the money unit, or changing any formula in §6.
- Never change frozen snapshot rows without the user's confirmation.
- Write tests alongside each step; `npm test` must pass before moving on.
- Keep each screen's JS module under about 400 lines; split it if larger.

---

## 15. Glossary

**CAS:** Consolidated Account Statement (NSDL/CDSL for demat, CAMS/KFintech for mutual funds). **ISIN:** International Securities Identification Number. **RTA:** Registrar and Transfer Agent (CAMS, KFintech). **Successor:** the holding that replaces one that was switched, merged or had its ISIN changed. **Batch:** one imported statement, staged for review before commit. **SoA:** Statement of Account, the non-demat form of mutual fund holding. **SIP:** Systematic Investment Plan. **Sinking fund:** money set aside monthly for known annual costs. **Earmarked:** the part of an asset's value assigned to a goal. **Snapshot:** a frozen record of all metrics on a date. **Glide path:** gradually moving a goal from equity to debt as its date approaches. **Paise:** 1/100 of a rupee; the storage unit for money.
