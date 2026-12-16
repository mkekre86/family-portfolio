-- FR-19e: the share of a holding that is equity (0 to 1), typed by the user for mixed holdings such as NPS.
-- Empty means it is assumed from the asset class.
ALTER TABLE holding ADD COLUMN equity_pct REAL CHECK (equity_pct IS NULL OR (equity_pct >= 0 AND equity_pct <= 1));
