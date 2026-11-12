-- FD and RD maturity date on bank accounts, for the maturity alerts. Holdings already have one.
ALTER TABLE bank_account ADD COLUMN maturity_date TEXT;
