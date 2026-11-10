// Suggests instrument and asset class for a new holding (§12.7 inference hints).
const GOLD_NAME = /gold(?!man)|\bsgb\b/i;
export const BOND_NAME = /\bbonds?\b|debenture|\bncds?\b|non[\s-]*convert/i;
const REIT_NAME = /\breit\b|real estate investment trust/i;
const INVIT_NAME = /\binvit\b|infrastructure investment trust/i;
const unsure = (assetClass) => ({ instrument: 'Other', asset_class: assetClass, confident: false });

const RULES = [
  [/liquid|overnight|money market/i, 'Liquid / Overnight MF', 'Debt'],
  [GOLD_NAME, 'Gold ETF / SGB', 'Gold'],
  [/hybrid|balanced|equity savings|multi asset|arbitrage/i, 'Hybrid MF', 'Hybrid'],
  [/gilt|bond|debt|income|corporate|banking & psu/i, 'Debt MF', 'Debt'],
  [/index|etf|nifty|sensex|bees/i, 'Index Fund / ETF', 'Equity'],
  [/flexi|large|mid|small|multi cap|elss|tax saver|focused|value|equity/i, 'Equity MF', 'Equity'],
];

export function inferClassification({ isin, name, instrument_hint: hint }) {
  if (/^IN[0-8]/.test(isin ?? '')) { // Government securities, including Sovereign Gold Bonds.
    if (GOLD_NAME.test(name)) return { instrument: 'Gold ETF / SGB', asset_class: 'Gold', confident: true };
    return { instrument: 'Bonds / NCD', asset_class: 'Debt', confident: true };
  }
  if (isin?.startsWith('INE')) {
    if (REIT_NAME.test(name)) return unsure('Real Estate');
    if (INVIT_NAME.test(name) || /preference/i.test(name)) return unsure('Other');
    if (hint === 'Bonds' || BOND_NAME.test(name)) return { instrument: 'Bonds / NCD', asset_class: 'Debt', confident: true };
    return { instrument: 'Direct Equity', asset_class: 'Equity', confident: true };
  }
  for (const [re, instrument, assetClass] of RULES) {
    if (re.test(name)) return { instrument, asset_class: assetClass, confident: true };
  }
  return unsure('Other');
}
