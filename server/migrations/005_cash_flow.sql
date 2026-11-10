-- FR-31: monthly cash-flow log. Past snapshots keep NULL here; only new ones capture it.

CREATE TABLE cash_flow_month (
  id INTEGER PRIMARY KEY,
  month TEXT NOT NULL UNIQUE,                     -- YYYY-MM
  essential_expense_paise INTEGER NOT NULL DEFAULT 0,
  other_expense_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE cash_flow_income (
  month_id INTEGER NOT NULL REFERENCES cash_flow_month(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES member(id),
  income_paise INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month_id, member_id)
);
CREATE INDEX ix_cash_income_member ON cash_flow_income(member_id);

ALTER TABLE snapshot_summary ADD COLUMN monthly_income_paise INTEGER;
ALTER TABLE snapshot_summary ADD COLUMN monthly_expense_paise INTEGER;
ALTER TABLE snapshot_summary ADD COLUMN savings_rate REAL;
