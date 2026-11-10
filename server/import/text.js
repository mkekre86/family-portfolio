// Plain-English formatting for review reasons.
import { displayDate } from '../calc.js';

export const inrText = (paise) => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(paise / 100))}`;
export { displayDate };
