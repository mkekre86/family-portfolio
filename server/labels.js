// Display names shared by the API and the dashboard alerts. Pure: no database access.

/**
 * A bank account as "Owner - Bank - Type - Purpose - ••1234". Empty parts are left out.
 * Pass withOwner: false where the owner already has its own column.
 * Only the last 4 characters are ever stored, so this never shows a full number.
 */
export function bankLabel(b, { withOwner = true } = {}) {
  return [withOwner ? b.owner_name : null, b.bank_name, b.account_type, b.purpose, b.account_last4 ? `••${b.account_last4}` : null]
    .map((part) => (part == null ? '' : String(part).trim()))
    .filter(Boolean)
    .join(' - ');
}
