-- SIPs can be weekly or monthly, and into a mutual fund or a stock.
-- monthly_amount_paise stays the monthly equivalent every formula uses; the server derives it
-- from instalment_amount_paise and frequency on save (weekly = instalment × 52 / 12).
ALTER TABLE sip ADD COLUMN sip_type TEXT NOT NULL DEFAULT 'Mutual Fund' CHECK (sip_type IN ('Mutual Fund','Stock'));
ALTER TABLE sip ADD COLUMN frequency TEXT NOT NULL DEFAULT 'Monthly' CHECK (frequency IN ('Weekly','Monthly'));
ALTER TABLE sip ADD COLUMN instalment_amount_paise INTEGER;
ALTER TABLE sip ADD COLUMN debit_weekday INTEGER CHECK (debit_weekday BETWEEN 1 AND 7); -- 1 = Monday, for weekly SIPs
UPDATE sip SET instalment_amount_paise = monthly_amount_paise;
