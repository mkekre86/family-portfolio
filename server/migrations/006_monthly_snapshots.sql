-- Journey becomes monthly: one snapshot per calendar month. The current month stays open and
-- refreshes itself; earlier months are frozen. Runs with foreign keys off, so children are removed by hand.

ALTER TABLE snapshot ADD COLUMN month TEXT;
ALTER TABLE snapshot ADD COLUMN is_frozen INTEGER NOT NULL DEFAULT 1;

-- Keep the latest snapshot in each month, and move review links to it.
CREATE TEMP TABLE snapshot_keep AS
  SELECT s.id AS old_id, (SELECT k.id FROM snapshot k WHERE substr(k.as_of_date, 1, 7) = substr(s.as_of_date, 1, 7)
    ORDER BY k.as_of_date DESC LIMIT 1) AS keep_id
  FROM snapshot s;
UPDATE review_session SET snapshot_id = (SELECT keep_id FROM snapshot_keep WHERE old_id = review_session.snapshot_id)
  WHERE snapshot_id IN (SELECT old_id FROM snapshot_keep);
DELETE FROM snapshot_summary WHERE snapshot_id IN (SELECT old_id FROM snapshot_keep WHERE old_id <> keep_id);
DELETE FROM snapshot_goal WHERE snapshot_id IN (SELECT old_id FROM snapshot_keep WHERE old_id <> keep_id);
DELETE FROM snapshot_breakdown WHERE snapshot_id IN (SELECT old_id FROM snapshot_keep WHERE old_id <> keep_id);
DELETE FROM snapshot WHERE id IN (SELECT old_id FROM snapshot_keep WHERE old_id <> keep_id);
DROP TABLE snapshot_keep;

UPDATE snapshot SET month = substr(as_of_date, 1, 7),
  is_frozen = CASE WHEN substr(as_of_date, 1, 7) < strftime('%Y-%m', 'now', 'localtime') THEN 1 ELSE 0 END;
CREATE UNIQUE INDEX ux_snapshot_month ON snapshot(month);

-- Snapshots are no longer made by hand.
UPDATE checklist_template SET label = 'Check this month''s Journey' WHERE review_type = 'quarterly' AND label = 'Create snapshot';
