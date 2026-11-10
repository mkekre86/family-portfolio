-- Review checklists from the desk poster (spec §5.7).

INSERT INTO checklist_template (review_type, event_name, label, sort_order) VALUES
  ('monthly', NULL, 'All SIPs went through', 1),
  ('monthly', NULL, 'Sinking-fund transfer done', 2),
  ('monthly', NULL, 'Check insurance "due soon"', 3),

  ('quarterly', NULL, 'Update all values', 1),
  ('quarterly', NULL, 'Check % funded on every goal', 2),
  ('quarterly', NULL, 'Give unallocated money a goal', 3),
  ('quarterly', NULL, 'Create snapshot', 4),

  ('annual', NULL, 'Step up SIPs with salary hikes', 1),
  ('annual', NULL, 'Revise goal costs (school fees)', 2),
  ('annual', NULL, 'Rebalance any goal >5% off equity target', 3),
  ('annual', NULL, 'Review term & health cover', 4),
  ('annual', NULL, 'Tax planning', 5),

  ('event', 'Job change', 'Transfer EPF (don''t withdraw)', 1),
  ('event', 'Job change', 'Confirm no gap in health cover', 2),
  ('event', 'Job change', 'Update salary account / SIP debit bank', 3),

  ('event', 'Bonus / windfall', 'Emergency fund topped up first', 1),
  ('event', 'Bonus / windfall', 'Assign remainder to a goal', 2),

  ('event', 'Market falls sharply', 'Do not stop SIPs', 1),
  ('event', 'Market falls sharply', 'Check whether rebalancing is triggered', 2),

  ('event', 'Goal within 3 years', 'Start shifting that goal from equity to debt', 1);
