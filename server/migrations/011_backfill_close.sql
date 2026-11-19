-- FR-36a: an older statement can propose closing a fund that a later statement no longer lists.
-- SQLite cannot change a CHECK constraint, so the review item table is rebuilt with the new type.
CREATE TABLE import_review_item_new (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN
    ('unmapped_owner','new_holding','link_manual','close','link_successor','merge','demerge',
     'missing','possible_redemption','value_conflict','classification','backfill_close')),
  old_holding_ids TEXT,
  import_record_ids TEXT,
  proposal TEXT NOT NULL,
  reason TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','rejected')),
  decided_at TEXT
);
INSERT INTO import_review_item_new SELECT * FROM import_review_item;
DROP TABLE import_review_item;
ALTER TABLE import_review_item_new RENAME TO import_review_item;
CREATE INDEX ix_item_batch ON import_review_item(batch_id);
