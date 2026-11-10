-- Default settings and the lookup values from the v2 workbook "Lists" sheet (spec §5.1).

INSERT INTO setting (key, value) VALUES
  ('hybrid_equity_weight', '0.5'),
  ('due_soon_days', '45'),
  ('emergency_months', '6'),
  ('default_inflation', '0.06'),
  ('education_inflation', '0.10'),
  ('backup_keep', '20'),
  ('lan_mode', '0'),
  ('pin_hash', '');

INSERT INTO lookup (category, value, sort_order) VALUES
  ('bank_account_type', 'Salary', 1), ('bank_account_type', 'Savings', 2), ('bank_account_type', 'Current', 3),
  ('bank_account_type', 'Fixed Deposit', 4), ('bank_account_type', 'Recurring Deposit', 5), ('bank_account_type', 'Sweep-in FD', 6),

  ('bank_purpose', 'Salary', 1), ('bank_purpose', 'Household', 2), ('bank_purpose', 'Sinking Fund', 3),
  ('bank_purpose', 'Emergency', 4), ('bank_purpose', 'Investment Transit', 5), ('bank_purpose', 'Other', 6),

  ('inv_account_type', 'Demat', 1), ('inv_account_type', 'MF - SoA', 2), ('inv_account_type', 'MF - Demat', 3),
  ('inv_account_type', 'EPF / UAN', 4), ('inv_account_type', 'PPF', 5), ('inv_account_type', 'NPS', 6),
  ('inv_account_type', 'Sukanya Samriddhi', 7), ('inv_account_type', 'Post Office', 8),
  ('inv_account_type', 'Bonds / RBI Retail', 9), ('inv_account_type', 'Other', 10),

  ('instrument', 'Equity MF', 1), ('instrument', 'Index Fund / ETF', 2), ('instrument', 'Hybrid MF', 3),
  ('instrument', 'Debt MF', 4), ('instrument', 'Liquid / Overnight MF', 5), ('instrument', 'Direct Equity', 6),
  ('instrument', 'Gold ETF / SGB', 7), ('instrument', 'Bonds / NCD', 8), ('instrument', 'Fixed Deposit', 9),
  ('instrument', 'RD', 10), ('instrument', 'PPF', 11), ('instrument', 'EPF', 12), ('instrument', 'NPS', 13),
  ('instrument', 'Sukanya Samriddhi', 14), ('instrument', 'Physical Gold', 15), ('instrument', 'Other', 16),

  ('asset_class', 'Equity', 1), ('asset_class', 'Hybrid', 2), ('asset_class', 'Debt', 3), ('asset_class', 'Gold', 4),
  ('asset_class', 'Cash', 5), ('asset_class', 'Real Estate', 6), ('asset_class', 'Other', 7),

  ('liquidity', 'Same day', 1), ('liquidity', '1-3 days', 2), ('liquidity', 'Within a month', 3),
  ('liquidity', 'At maturity', 4), ('liquidity', 'Locked-in', 5),

  ('goal_tier', 'Tier 0 - Safety', 1), ('goal_tier', 'Tier 1 - Annual', 2),
  ('goal_tier', 'Tier 2 - Medium term', 3), ('goal_tier', 'Tier 3 - Long term', 4),

  ('goal_priority', 'Must-have', 1), ('goal_priority', 'Important', 2), ('goal_priority', 'Nice-to-have', 3),

  ('policy_type', 'Term Life', 1), ('policy_type', 'Health - Family Floater', 2), ('policy_type', 'Health - Individual', 3),
  ('policy_type', 'Health - Super Top-up', 4), ('policy_type', 'Personal Accident', 5), ('policy_type', 'Critical Illness', 6),
  ('policy_type', 'Vehicle', 7), ('policy_type', 'Home', 8), ('policy_type', 'Other', 9),

  ('commitment_category', 'School Fees', 1), ('commitment_category', 'School Transport / Books', 2),
  ('commitment_category', 'Subscriptions', 3), ('commitment_category', 'Property Tax / Society', 4),
  ('commitment_category', 'Vehicle', 5), ('commitment_category', 'Festivals / Gifts', 6), ('commitment_category', 'Other', 7),

  ('liability_type', 'Home Loan', 1), ('liability_type', 'Car Loan', 2), ('liability_type', 'Personal Loan', 3),
  ('liability_type', 'Education Loan', 4), ('liability_type', 'Credit Card', 5), ('liability_type', 'Other', 6);

INSERT INTO lookup (category, value, sort_order, meta) VALUES
  ('frequency', 'Annual', 1, '{"per_year":1}'),
  ('frequency', 'Half-yearly', 2, '{"per_year":2}'),
  ('frequency', 'Quarterly', 3, '{"per_year":4}'),
  ('frequency', 'Monthly', 4, '{"per_year":12}'),
  ('frequency', 'One-time', 5, '{"per_year":1}');
