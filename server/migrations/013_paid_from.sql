-- FR-19d: an optional "Paid from" bank account on each yearly bill and insurance policy. A label only:
-- it changes no saved, earmarked or covered figure.
ALTER TABLE commitment ADD COLUMN paid_from_bank_account_id INTEGER REFERENCES bank_account(id);
ALTER TABLE insurance_policy ADD COLUMN paid_from_bank_account_id INTEGER REFERENCES bank_account(id);
