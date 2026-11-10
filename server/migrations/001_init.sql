-- All of spec §5. Generated from the spec text; do not edit after release.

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
--              backup_keep=20, lan_mode=0, pin_hash=''

CREATE TABLE lookup (                              -- replaces the Excel "Lists" sheet
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,                          -- see list below
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  meta TEXT,                                       -- JSON, e.g. {"per_year":4} for frequency
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (category, value)
);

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

CREATE TABLE bank_account (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  bank_name TEXT NOT NULL,
  account_type TEXT NOT NULL,                      -- lookup bank_account_type
  account_last4 TEXT CHECK (account_last4 IS NULL OR length(account_last4) <= 4),
  purpose TEXT NOT NULL,                           -- lookup bank_purpose
  nominee_registered INTEGER,                      -- 1 / 0 / NULL = unknown
  nominee_name TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE bank_balance (
  id INTEGER PRIMARY KEY,
  bank_account_id INTEGER NOT NULL REFERENCES bank_account(id),
  as_of_date TEXT NOT NULL,
  balance_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (bank_account_id, as_of_date)             -- same date again = update that row
);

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

CREATE TABLE goal (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL,                              -- lookup goal_tier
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
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('bank_account','holding')),
  asset_id INTEGER NOT NULL,                       -- FK enforced in the app layer by asset_kind
  goal_id INTEGER NOT NULL REFERENCES goal(id),
  pct REAL NOT NULL CHECK (pct > 0 AND pct <= 1),
  effective_from TEXT NOT NULL,
  effective_to TEXT,                               -- NULL = still in force
  created_at TEXT NOT NULL
);
CREATE INDEX ix_alloc_asset ON allocation(asset_kind, asset_id);

CREATE TABLE sip (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  scheme_name TEXT NOT NULL,
  holding_id INTEGER REFERENCES holding(id),
  investment_account_id INTEGER REFERENCES investment_account(id),
  monthly_amount_paise INTEGER NOT NULL,           -- quarterly or annual contributions entered as monthly equivalent
  debit_day INTEGER CHECK (debit_day BETWEEN 1 AND 31),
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

CREATE TABLE snapshot (
  id INTEGER PRIMARY KEY,
  as_of_date TEXT NOT NULL UNIQUE,                 -- one snapshot per date; re-run = replace (with confirmation)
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
  stale_value_paise INTEGER                        -- value from observations older than 90 days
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

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  entity TEXT NOT NULL, entity_id INTEGER,
  action TEXT NOT NULL CHECK (action IN ('create','update','delete','close')),
  changes TEXT                                     -- JSON {field:[old,new]}
);

-- NFR-7: indexes on every foreign key. The UNIQUE (entity, as_of_date) constraints on the
-- observation tables already provide the (entity_id, as_of_date) indexes.
CREATE INDEX ix_bank_owner ON bank_account(owner_member_id);
CREATE INDEX ix_inv_owner ON investment_account(owner_member_id);
CREATE INDEX ix_inv_guardian ON investment_account(guardian_member_id);
CREATE INDEX ix_holding_owner ON holding(owner_member_id);
CREATE INDEX ix_holding_account ON holding(investment_account_id);
CREATE INDEX ix_member_guardian ON member(guardian_member_id);
CREATE INDEX ix_goal_member ON goal(for_member_id);
CREATE INDEX ix_alloc_goal ON allocation(goal_id);
CREATE INDEX ix_sip_owner ON sip(owner_member_id);
CREATE INDEX ix_sip_holding ON sip(holding_id);
CREATE INDEX ix_sip_account ON sip(investment_account_id);
CREATE INDEX ix_sip_bank ON sip(debit_bank_account_id);
CREATE INDEX ix_sip_goal ON sip(goal_id);
CREATE INDEX ix_policy_holder ON insurance_policy(policyholder_member_id);
CREATE INDEX ix_policy_payer ON insurance_policy(premium_payer_member_id);
CREATE INDEX ix_commit_for ON commitment(for_member_id);
CREATE INDEX ix_commit_payer ON commitment(payer_member_id);
CREATE INDEX ix_liab_owner ON liability(owner_member_id);
CREATE INDEX ix_review_snapshot ON review_session(snapshot_id);
CREATE INDEX ix_review_item ON review_item(review_session_id);
CREATE INDEX ix_decision_goal ON decision(goal_id);
CREATE INDEX ix_decision_review ON decision(review_session_id);
CREATE INDEX ix_snapshot_goal ON snapshot_goal(goal_id);
