// `npm run demo`: fills demo.db with made-up data: two years of quarterly values and a monthly Journey.
import { addDays, valueFromUnits } from '../calc.js';
import { nowIso, todayIso } from '../http.js';
import { insertStarterGoals } from '../routes/system.js';
import { saveBankBalance, saveCashBalance, saveLiabilityBalance } from './observations.js';
import { fillMissingMonths } from './snapshot.js';

const RUPEE = 100;
const QUARTERS = 9;
const DAYS_PER_QUARTER = 91;

export async function seedDemo(db) {
  if (db.prepare('SELECT 1 FROM household').get()) return;
  const now = nowIso();
  const today = todayIso();
  const ts = { created_at: now, updated_at: now };
  const insert = (table, values) => {
    const keys = Object.keys(values);
    return Number(db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => values[k])).lastInsertRowid);
  };

  const dates = Array.from({ length: QUARTERS }, (_, i) => addDays(today, -(QUARTERS - 1 - i) * DAYS_PER_QUARTER));
  const growth = (i, start, rate) => Math.round(start * (1 + rate) ** i);

  db.transaction(() => {
    db.prepare("INSERT INTO household (id, name, currency, created_at) VALUES (1, 'Demo Family', 'INR', ?)").run(now);
    const member = (name, kind, relation, minor = 0) => insert('member', { name, kind, relation, is_minor: minor, ...ts });
    const self = member('Self', 'person', 'Self');
    const spouse = member('Spouse', 'person', 'Spouse');
    member('Child 1', 'person', 'Child', 1);
    member('Joint', 'joint', null);
    member('Family', 'family', null);

    insertStarterGoals(db, now);
    db.prepare("UPDATE goal SET monthly_essential_expense_paise = ? WHERE name = 'Emergency Fund'").run(60000 * RUPEE);
    const goals = Object.fromEntries(db.prepare('SELECT id, name FROM goal').all().map((g) => [g.name, g.id]));

    const bank = (owner, name, type, purpose, last4) => insert('bank_account', { owner_member_id: owner, bank_name: name, account_type: type, purpose, account_last4: last4, nominee_registered: 1, ...ts });
    const salary = bank(self, 'Sample Bank', 'Salary', 'Salary', '1111');
    const emergency = bank(spouse, 'Example Bank', 'Fixed Deposit', 'Emergency', '2222');
    db.prepare('UPDATE bank_account SET maturity_date = ? WHERE id = ?').run(addDays(today, 20), emergency);
    const sinking = bank(self, 'Sample Bank', 'Savings', 'Annual Commitments', '3333');
    const household = bank(spouse, 'Example Bank', 'Savings', 'Household', '4444');

    const inv = (owner, type, provider) => insert('investment_account', { owner_member_id: owner, account_type: type, provider, nominee_registered: 1, ...ts });
    const selfMf = inv(self, 'MF - SoA', 'Demo Mutual Fund');
    const spouseMf = inv(spouse, 'MF - SoA', 'Sample Mutual Fund');
    const epf = inv(self, 'EPF / UAN', 'EPFO');
    const selfNps = inv(self, 'NPS', 'Sample Pension Fund');
    const spouseNps = inv(spouse, 'NPS', 'Sample Pension Fund');

    const holding = (accountId, owner, instrument, name, assetClass, mode) => insert('holding', { investment_account_id: accountId, owner_member_id: owner, instrument, name, asset_class: assetClass, valuation_mode: mode, ...ts });
    const flexi = holding(selfMf, self, 'Equity MF', 'Demo Flexi Cap Fund - Direct Growth', 'Equity', 'units_price');
    const index = holding(spouseMf, spouse, 'Index Fund / ETF', 'Sample Nifty 50 Index Fund', 'Equity', 'units_price');
    const hybrid = holding(selfMf, self, 'Hybrid MF', 'Demo Balanced Advantage Fund', 'Hybrid', 'units_price');
    const epfH = holding(epf, self, 'EPF', 'EPF balance', 'Debt', 'manual');
    // FR-19e: one NPS account has its real equity share; the other is blank, so the Dashboard shows what is assumed.
    const npsSelf = holding(selfNps, self, 'NPS', 'NPS Tier I - Self', 'Hybrid', 'manual');
    db.prepare('UPDATE holding SET equity_pct = 0.75 WHERE id = ?').run(npsSelf);
    const npsSpouse = holding(spouseNps, spouse, 'NPS', 'NPS Tier I - Spouse', 'Hybrid', 'manual');

    // Cash in hand (FR-3a): the safe was last counted 7 months ago, so its reminder (FR-40a) shows.
    const cashPlace = (owner, location) => insert('cash_place', { owner_member_id: owner, location, ...ts });
    const safe = cashPlace(self, 'Home safe');
    const wallet = cashPlace(spouse, 'Wallet');
    saveCashBalance(db, safe, dates[0], 40000 * RUPEE);
    saveCashBalance(db, safe, addDays(today, -210), 50000 * RUPEE);
    saveCashBalance(db, wallet, today, 8000 * RUPEE);

    const loan = insert('liability', { owner_member_id: self, liability_type: 'Home Loan', lender: 'Sample Bank', interest_rate: 0.085, emi_paise: 45000 * RUPEE, ...ts });

    const allocate = (kind, id, goal, pct) => insert('allocation', { asset_kind: kind, asset_id: id, goal_id: goals[goal], pct, effective_from: dates[0], created_at: now });
    allocate('bank_account', emergency, 'Emergency Fund', 1);
    allocate('bank_account', sinking, 'Annual Commitments', 1);
    allocate('bank_account', household, 'Annual Commitments', 0.3); // FR-19b: part of a household account also counts as saved.
    allocate('holding', flexi, 'Retirement', 0.7);
    allocate('holding', flexi, 'Child 1 Higher Education', 0.3);
    allocate('holding', index, 'Child 1 Higher Education', 1);
    allocate('holding', hybrid, 'Retirement', 1);
    allocate('holding', epfH, 'Retirement', 1);
    allocate('holding', npsSelf, 'Retirement', 1);
    allocate('holding', npsSpouse, 'Retirement', 1);

    insert('sip', { owner_member_id: self, scheme_name: 'Demo Flexi Cap Fund', holding_id: flexi, monthly_amount_paise: 25000 * RUPEE, instalment_amount_paise: 25000 * RUPEE, debit_bank_account_id: salary, debit_day: 5, goal_id: goals.Retirement, ...ts });
    insert('sip', { owner_member_id: spouse, scheme_name: 'Sample Nifty 50 Index Fund', holding_id: index, monthly_amount_paise: 15000 * RUPEE, instalment_amount_paise: 15000 * RUPEE, debit_bank_account_id: salary, debit_day: 10, goal_id: goals['Child 1 Higher Education'], ...ts });
    insert('insurance_policy', { policy_type: 'Term Life', insurer: 'Sample Life', policyholder_member_id: self, sum_insured_paise: 20000000 * RUPEE, annual_premium_paise: 22000 * RUPEE, next_due_date: addDays(today, 30), ...ts });
    insert('insurance_policy', { policy_type: 'Health - Family Floater', insurer: 'Example Health', members_covered: 'Self, Spouse, Child 1', sum_insured_paise: 1500000 * RUPEE, annual_premium_paise: 28000 * RUPEE, next_due_date: addDays(today, 150), ...ts });
    // FR-19d: School fees are paid from the Annual Commitments account; Property tax from Salary, outside the pool.
    insert('commitment', { item: 'School fees', category: 'School Fees', amount_per_payment_paise: 60000 * RUPEE, frequency: 'Quarterly', next_due_date: addDays(today, 20), paid_from_bank_account_id: sinking, ...ts });
    // FR-19c: a large bill soon after the school fees, so the Covered column shows a shortfall.
    insert('commitment', { item: 'Property tax', category: 'Property Tax / Society', amount_per_payment_paise: 120000 * RUPEE, frequency: 'Annual', next_due_date: addDays(today, 45), paid_from_bank_account_id: salary, ...ts });
    insert('commitment', { item: 'Society maintenance', category: 'Property Tax / Society', amount_per_payment_paise: 36000 * RUPEE, frequency: 'Annual', next_due_date: addDays(today, 200), ...ts });

    dates.forEach((d, i) => {
      saveBankBalance(db, salary, d, growth(i, 200000, 0.02) * RUPEE);
      saveBankBalance(db, emergency, d, growth(i, 300000, 0.015) * RUPEE);
      saveBankBalance(db, sinking, d, growth(i, 80000, 0.04) * RUPEE);
      saveBankBalance(db, household, d, growth(i, 100000, 0.01) * RUPEE);
      saveLiabilityBalance(db, loan, d, (3500000 - i * 45000) * RUPEE);
      const valuation = (id, units, price) => insert('holding_valuation', { holding_id: id, as_of_date: d, units, price, value_paise: valueFromUnits(units, price), source: 'manual', created_at: now });
      valuation(flexi, 8000 + i * 240, 120 * 1.03 ** i);
      valuation(index, 12000 + i * 300, 45 * 1.025 ** i);
      valuation(hybrid, 5000, 60 * 1.015 ** i);
      const manual = (id, rupees) => insert('holding_valuation', { holding_id: id, as_of_date: d, value_paise: rupees * RUPEE, source: 'manual', created_at: now });
      manual(epfH, growth(i, 900000, 0.03));
      manual(npsSelf, growth(i, 240000, 0.035));
      manual(npsSpouse, growth(i, 120000, 0.03));
    });

    insert('decision', { decision_date: dates[5], title: 'Raised retirement SIP by ₹5,000', rationale: 'Annual salary hike', rule_followed: 'Step up SIPs with salary hikes', goal_id: goals.Retirement, created_at: now });
  })();

  const ctx = { db, config: { dataDir: null } };
  await fillMissingMonths({ ...ctx, skipBackup: true });
}
