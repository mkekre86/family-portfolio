// Suggests instrument and asset class for a new holding (§12.7 inference hints).
const RULES = [
  [/liquid|overnight|money market/i, 'Liquid / Overnight MF', 'Debt'],
  [/gold/i, 'Gold ETF / SGB', 'Gold'],
  [/hybrid|balanced|equity savings|multi asset|arbitrage/i, 'Hybrid MF', 'Hybrid'],
  [/gilt|bond|debt|income|corporate|banking & psu/i, 'Debt MF', 'Debt'],
  [/index|etf|nifty|sensex|bees/i, 'Index Fund / ETF', 'Equity'],
  [/flexi|large|mid|small|multi cap|elss|tax saver|focused|value|equity/i, 'Equity MF', 'Equity'],
];

export function inferClassification({ isin, name, instrument_hint: hint }) {
  if (isin?.startsWith('INE')) {
    if (hint === 'Bonds' || /bond|debenture|ncd/i.test(name)) return { instrument: 'Bonds / NCD', asset_class: 'Debt', confident: true };
    return { instrument: 'Direct Equity', asset_class: 'Equity', confident: true };
  }
  for (const [re, instrument, assetClass] of RULES) {
    if (re.test(name)) return { instrument, asset_class: assetClass, confident: true };
  }
  return { instrument: 'Other', asset_class: 'Other', confident: false };
}
