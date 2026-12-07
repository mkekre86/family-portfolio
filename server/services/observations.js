// Writes dated observations. A new date adds a row; the same date updates that row (§5.3).
// created_at is when the row was last written, which tells frozen Journey months they are out of date.
import { valueFromUnits } from '../calc.js';
import { ApiError, audit, nowIso } from '../http.js';

export function saveBankBalance(db, accountId, date, paise) {
  db.prepare(`INSERT INTO bank_balance (bank_account_id, as_of_date, balance_paise, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (bank_account_id, as_of_date) DO UPDATE SET balance_paise = excluded.balance_paise, created_at = excluded.created_at`)
    .run(accountId, date, paise, nowIso());
  audit(db, 'bank_balance', accountId, 'update', { [date]: [null, paise] });
}

export function saveCashBalance(db, placeId, date, paise) {
  db.prepare(`INSERT INTO cash_balance (cash_place_id, as_of_date, balance_paise, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (cash_place_id, as_of_date) DO UPDATE SET balance_paise = excluded.balance_paise, created_at = excluded.created_at`)
    .run(placeId, date, paise, nowIso());
  audit(db, 'cash_balance', placeId, 'update', { [date]: [null, paise] });
}

export function saveLiabilityBalance(db, liabilityId, date, paise) {
  db.prepare(`INSERT INTO liability_balance (liability_id, as_of_date, outstanding_paise, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (liability_id, as_of_date) DO UPDATE SET outstanding_paise = excluded.outstanding_paise, created_at = excluded.created_at`)
    .run(liabilityId, date, paise, nowIso());
  audit(db, 'liability_balance', liabilityId, 'update', { [date]: [null, paise] });
}

/** Computes value for units_price holdings, or takes the entered value for manual ones. */
export function resolveValuation(holding, { units, price, value }) {
  if (holding.valuation_mode === 'units_price') {
    if (!(units >= 0) || !(price >= 0) || units === null || price === null) {
      throw new ApiError(400, 'VALIDATION', `${holding.name}: units and price are required`, { units: 'Required', price: 'Required' });
    }
    return { units, price, value_paise: valueFromUnits(units, price) };
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new ApiError(400, 'VALIDATION', `${holding.name}: value must be zero or more`, { value: 'Must be zero or more' });
  }
  return { units: null, price: null, value_paise: value };
}

export function saveValuation(db, holding, date, input) {
  const v = resolveValuation(holding, input);
  db.prepare(`INSERT INTO holding_valuation (holding_id, as_of_date, units, price, value_paise, source, created_at)
    VALUES (?, ?, ?, ?, ?, 'manual', ?)
    ON CONFLICT (holding_id, as_of_date) DO UPDATE SET units = excluded.units, price = excluded.price,
      value_paise = excluded.value_paise, source = 'manual', import_batch_id = NULL, created_at = excluded.created_at`)
    .run(holding.id, date, v.units, v.price, v.value_paise, nowIso());
  audit(db, 'holding_valuation', holding.id, 'update', { [date]: [null, v.value_paise] });
  return v;
}

/** Closing keeps the history and adds a zero on the closing date, so later dates read as nil. */
export function closeHolding(db, holding, closedDate) {
  db.prepare("UPDATE holding SET status = 'closed', closed_date = ?, updated_at = ? WHERE id = ?")
    .run(closedDate, nowIso(), holding.id);
  db.prepare(`INSERT INTO holding_valuation (holding_id, as_of_date, units, price, value_paise, source, created_at)
    VALUES (?, ?, ?, ?, 0, 'manual', ?)
    ON CONFLICT (holding_id, as_of_date) DO UPDATE SET units = excluded.units, price = excluded.price, value_paise = 0, created_at = excluded.created_at`)
    .run(holding.id, closedDate, holding.valuation_mode === 'units_price' ? 0 : null, holding.valuation_mode === 'units_price' ? 0 : null, nowIso());
  audit(db, 'holding', holding.id, 'close', { status: [holding.status, 'closed'], closed_date: [holding.closed_date, closedDate] });
}
