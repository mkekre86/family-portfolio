# Security policy

Family Portfolio keeps a household's financial records, so we take security reports seriously.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through GitHub instead: go to the **Security** tab of this repository and choose **Report a vulnerability**.

Include what you found, how to reproduce it, and which version you used (shown under **Settings**). You'll get a reply within 7 days. Once a fix is released, we will credit you in the changelog unless you prefer otherwise.

## Supported versions

Only the latest release gets security fixes. Upgrading keeps your data: replace the app folder and keep `FamilyPortfolioData`.

## What is in scope

- Anything that sends data off the computer, or lets another device read it, without LAN mode turned on
- Bypassing the LAN-mode PIN
- Full account, folio, PAN or DP numbers, PDFs or statement passwords being written to disk or logs
- Cross-site scripting or SQL injection through any field or imported file
- A crafted PDF or Excel file that runs code or crashes the importer in a way that damages data

## Known limits (by design)

- The database file is not encrypted. Protect it with full-disk encryption such as FileVault or BitLocker.
- In LAN mode, traffic on the home network is plain HTTP. Use LAN mode only on a Wi-Fi network you trust.
