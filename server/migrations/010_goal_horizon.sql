-- Goal tiers are now worked out from the target year (calc.js goalHorizon), so the list is no longer offered.
-- The rows stay for history: old snapshots still name them.
UPDATE lookup SET is_active = 0 WHERE category = 'goal_tier';
