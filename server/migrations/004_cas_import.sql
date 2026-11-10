-- CAS import tables (spec §12.6). The migration runner has foreign keys OFF while this runs,
-- which the holding table rebuild below requires.

ALTER TABLE investment_account ADD COLUMN account_hash TEXT;
CREATE UNIQUE INDEX ux_inv_account_hash ON investment_account(account_hash) WHERE account_hash IS NOT NULL;

-- Standard SQLite table rebuild: holding.status gains 'linked', and the new columns go in here.
CREATE TABLE holding_new (
  id INTEGER PRIMARY KEY,
  investment_account_id INTEGER NOT NULL REFERENCES investment_account(id),
  owner_member_id INTEGER NOT NULL REFERENCES member(id),
  instrument TEXT NOT NULL,
  name TEXT NOT NULL,
  isin TEXT,
  folio_last4 TEXT,
  asset_class TEXT NOT NULL,
  liquidity TEXT,
  maturity_date TEXT,
  valuation_mode TEXT NOT NULL CHECK (valuation_mode IN ('units_price','manual')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','linked')),
  closed_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  holding_key TEXT,
  successor_holding_id INTEGER REFERENCES holding(id),
  missing_since TEXT,
  classification_confirmed INTEGER NOT NULL DEFAULT 1
);
INSERT INTO holding_new (id, investment_account_id, owner_member_id, instrument, name, isin, folio_last4,
    asset_class, liquidity, maturity_date, valuation_mode, status, closed_date, notes, created_at, updated_at)
  SELECT id, investment_account_id, owner_member_id, instrument, name, isin, folio_last4,
    asset_class, liquidity, maturity_date, valuation_mode, status, closed_date, notes, created_at, updated_at
  FROM holding;
DROP TABLE holding;
ALTER TABLE holding_new RENAME TO holding;
CREATE INDEX ix_holding_owner ON holding(owner_member_id);
CREATE INDEX ix_holding_account ON holding(investment_account_id);
CREATE INDEX ix_holding_successor ON holding(successor_holding_id);
CREATE INDEX ix_holding_isin ON holding(isin);
CREATE UNIQUE INDEX ux_holding_key ON holding(holding_key) WHERE holding_key IS NOT NULL;

ALTER TABLE holding_valuation ADD COLUMN import_batch_id INTEGER REFERENCES import_batch(id);
CREATE INDEX ix_valuation_batch ON holding_valuation(import_batch_id);

CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_sha256 TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL, layout_version TEXT,
  statement_date TEXT NOT NULL, period_from TEXT, period_to TEXT,
  investor_summary TEXT,
  status TEXT NOT NULL CHECK (status IN ('staged','committed','discarded','failed','reverted')),
  counts TEXT,
  warnings TEXT,
  override_incomplete INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, committed_at TEXT, reverted_at TEXT
);

CREATE TABLE import_record (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  account_hash TEXT NOT NULL, account_last4 TEXT, provider TEXT, account_kind TEXT,
  holders TEXT,
  is_minor INTEGER NOT NULL DEFAULT 0,
  holding_key TEXT NOT NULL, isin TEXT, scheme_code TEXT, name TEXT, instrument_hint TEXT,
  units REAL, price REAL, value_paise INTEGER,
  transactions TEXT,
  resolved_member_id INTEGER REFERENCES member(id),
  matched_holding_id INTEGER REFERENCES holding(id),
  action TEXT CHECK (action IN ('update','create','skip'))
);
CREATE INDEX ix_record_batch ON import_record(batch_id);
CREATE INDEX ix_record_member ON import_record(resolved_member_id);
CREATE INDEX ix_record_holding ON import_record(matched_holding_id);

CREATE TABLE import_review_item (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN
    ('unmapped_owner','new_holding','link_manual','close','link_successor','merge','demerge',
     'missing','possible_redemption','value_conflict','classification')),
  old_holding_ids TEXT,
  import_record_ids TEXT,
  proposal TEXT NOT NULL,
  reason TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','rejected')),
  decided_at TEXT
);
CREATE INDEX ix_item_batch ON import_review_item(batch_id);

CREATE TABLE owner_map (
  id INTEGER PRIMARY KEY,
  match_type TEXT NOT NULL CHECK (match_type IN ('account','pan','name')),
  match_value TEXT NOT NULL,
  member_id INTEGER NOT NULL REFERENCES member(id),
  note TEXT, created_at TEXT NOT NULL,
  UNIQUE (match_type, match_value)
);
CREATE INDEX ix_owner_map_member ON owner_map(member_id);

CREATE TABLE isin_map (
  id INTEGER PRIMARY KEY,
  old_isin TEXT NOT NULL, new_isin TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  units_ratio REAL,
  reason TEXT,
  source TEXT NOT NULL CHECK (source IN ('user','import_confirmed')),
  created_at TEXT NOT NULL,
  UNIQUE (old_isin, new_isin)
);

CREATE TABLE holding_transaction (
  id INTEGER PRIMARY KEY,
  holding_id INTEGER NOT NULL REFERENCES holding(id),
  txn_date TEXT NOT NULL, txn_type TEXT NOT NULL,
  units REAL, amount_paise INTEGER, price REAL, balance_units REAL,
  description TEXT,
  import_batch_id INTEGER REFERENCES import_batch(id),
  UNIQUE (holding_id, txn_date, txn_type, units, amount_paise)
);
CREATE INDEX ix_txn_batch ON holding_transaction(import_batch_id);
