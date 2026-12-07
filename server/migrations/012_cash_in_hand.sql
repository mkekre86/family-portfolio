-- FR-3a: cash kept outside banks (a home safe, a wallet), one row per place, with dated balances like a bank account.
CREATE TABLE cash_place (
  id INTEGER PRIMARY KEY,
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  location TEXT NOT NULL,                          -- where it is kept, e.g. "Home safe"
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
  UNIQUE (cash_place_id, as_of_date)               -- same date again = update that row
);

-- Remind the household to count its cash after this many months (FR-40a).
INSERT OR IGNORE INTO setting (key, value) VALUES ('cash_update_months', '6');

-- Cash can be allocated to goals. SQLite cannot change a CHECK constraint, so the table is rebuilt.
CREATE TABLE allocation_new (
  id INTEGER PRIMARY KEY,
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('bank_account','holding','cash_place')),
  asset_id INTEGER NOT NULL,                       -- FK enforced in the app layer by asset_kind
  goal_id INTEGER NOT NULL REFERENCES goal(id),
  pct REAL NOT NULL CHECK (pct > 0 AND pct <= 1),
  effective_from TEXT NOT NULL,
  effective_to TEXT,                               -- NULL = still in force
  created_at TEXT NOT NULL
);
INSERT INTO allocation_new SELECT * FROM allocation;
DROP TABLE allocation;
ALTER TABLE allocation_new RENAME TO allocation;
CREATE INDEX ix_alloc_asset ON allocation(asset_kind, asset_id);

-- Journey months keep the cash total. Months frozen before this stay NULL.
ALTER TABLE snapshot_summary ADD COLUMN cash_in_hand_paise INTEGER;
