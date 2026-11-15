-- One name for the money kept for yearly bills: the "Sinking Fund" bank purpose becomes "Annual Commitments",
-- matching the Annual commitments tab, tile and starter goal. The meaning is unchanged.

-- If the user already added "Annual Commitments" to the list themselves, keep that row and retire the old one.
UPDATE lookup SET is_active = 1
  WHERE category = 'bank_purpose' AND value = 'Annual Commitments';
DELETE FROM lookup
  WHERE category = 'bank_purpose' AND value = 'Sinking Fund'
    AND EXISTS (SELECT 1 FROM lookup WHERE category = 'bank_purpose' AND value = 'Annual Commitments');
UPDATE lookup SET value = 'Annual Commitments'
  WHERE category = 'bank_purpose' AND value = 'Sinking Fund';

UPDATE bank_account SET purpose = 'Annual Commitments' WHERE purpose = 'Sinking Fund';

-- Reword the seeded checklist item, but leave it alone if the user has edited it.
UPDATE checklist_template SET label = 'Monthly transfer for annual commitments done'
  WHERE review_type = 'monthly' AND label = 'Sinking-fund transfer done';
