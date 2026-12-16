---
title: "14. Help and FAQ"
nav_order: 15
---

# 14. Help and FAQ

[← Keep your data safe](13-backup-privacy-phone.md) · [Guide home](index.md)

## Starting and stopping

**I double-clicked Start, but nothing opened.**
- Check that Node.js is installed. See [Install](02-install.md#step-1-install-nodejs).
- On a Mac, right-click **Start.command** and choose **Open** the first time.
- If the app is already running, open **http://127.0.0.1:4810** in your browser.

**I clicked Start, but the app was already running.**
That's fine. Start notices this and just opens the app in your browser.

**It says "Port 4810 is in use by another program".**
Another program on your computer is using the same address. Ask whoever set up your computer to copy `config.example.json` to `config.json` in the app folder and change the `port` number, for example to 4811. Then open **http://127.0.0.1:4811** instead.

**Do I have to keep my browser open?**
No. Closing the browser tab doesn't stop the app or lose anything. Your data is saved the moment you click Save.

**The page looks blank or old after an upgrade.**
Reload the page. On a Mac press Cmd+Shift+R, on Windows Ctrl+Shift+R.

## Entering data

**An account isn't on the Update Values page.**
Only **active** accounts and **holdings** appear. Check that the account is active. For EPF, PPF or NPS, make sure you added a **holding** inside the investment account, not just the account.

**I added a SIP, but my fund's value didn't change.**
That's expected. SIPs, bills and premiums in Cash Commitments are **plans**. Values change only when you enter them or import a statement.

**I paid a premium, but it still says "Overdue".**
Edit the policy and move **Next due** to next year. Do the same for annual commitments and renewed FDs.

**What's the difference between annual commitments and a sinking fund?**
There isn't one in this app. Annual commitments are your yearly bills, and the money you save each month to pay them is called **Saved for annual commitments**. Elsewhere you may see that money called a *sinking fund*. Keep it in a bank account with the purpose **Annual Commitments** and allocate it to the Annual Commitments goal. Money kept elsewhere counts too once you allocate it, or a share of it, to that goal. See [How annual commitments work](07-cash-commitments.md#how-annual-commitments-work).

**Saved for annual commitments shows less than I keep for those bills.**
Only money allocated to the Annual Commitments goal counts. On [Allocations](06-allocate-money.md), allocate each account that holds this money, or the right percentage of it, to that goal.

**A bill says "Short" on the Dashboard. What does that mean?**
If you pay your yearly bills in date order from what you've saved, plus the monthly set-aside until then, there won't be enough for that one. Move more money in and allocate it to the Annual Commitments goal, or plan for the gap. If you've already paid an earlier bill, move its **Next due** date on, since it still counts until you do. See [Will each bill be paid on time?](10-dashboard.md#will-each-bill-be-paid-on-time)

**Why isn't the Annual Commitments goal in the Dashboard's goals table?**
Yearly bills have their own **Annual commitments** table on the Dashboard, which lists each bill with its next due date. The goal is still on the **Goals** page. See [The annual commitments table](10-dashboard.md#the-annual-commitments-table).

**Can I see which account pays which bill?**
Yes. Edit the bill (or the insurance policy) in Cash Commitments and choose **Paid from**. The account then shows in the list and under the bill on the Dashboard. It's a label: the money for all yearly bills is still one pool, the accounts allocated to the Annual Commitments goal. A **Not in pool** badge means the bill is paid from an account outside that pool. See [Which account pays each bill?](10-dashboard.md#which-account-pays-each-bill)

**What counts as equity in my equity vs debt ratio?**
Shares, equity funds, index funds, and the equity part of NPS and hybrid funds. Everything else counts as debt, including bank balances, cash and gold. See [Equity vs debt](10-dashboard.md#equity-vs-debt).

**How do I tell the app how much of my NPS is equity?**
Go to **Accounts → Holdings**, click **Edit** on the NPS holding and fill in **Equity share %**. If it's blank, the asset class decides: 100% for Equity, 50% for Hybrid unless you changed that in Settings, and 0% for anything else. See [the steps](04-add-accounts.md#set-the-equity-share-of-an-nps-account).

**Why does an account have a purpose and an allocation?**
The purpose is a label for what a bank account is used for. It appears in the account's name. The allocation decides how much of the money counts towards which goal, and so what shows as **Saved for annual commitments**: a Household account allocated 30% to the Annual Commitments goal adds 30% of its balance. It can split one account across goals, leave part unallocated, cover investments too, and keep its history by date. For **Emergency** and **Annual Commitments** accounts you don't need to do both: saving the account allocates it 100% to the matching goal.

**Where did the Tier box on a goal go?**
The app now works it out for you from the target year and calls it the **horizon**: Short term (up to 3 years), Medium term (4 to 7) or Long term (8 or more). It changes by itself as the years pass. See [How far away is the goal?](05-set-goals.md#how-far-away-is-the-goal-the-horizon)

**How do I record cash I keep at home?**
Under **Accounts**, open the **Cash** tab and add one row for each place, such as *Home safe* or *Wallet*. Then enter what you counted. See [Cash in hand](04-add-accounts.md#cash-in-hand).

**Why does the Dashboard say my cash needs counting?**
Cash has no statement, so the app reminds you when a place hasn't been counted for 6 months. Count it and enter the amount, even if it hasn't changed. You can change the reminder period in **Settings**.

**Can I fix a value I typed wrongly?**
Yes. Enter the right value with the **same date** on Update Values, and it replaces the wrong one.

**What if I enter a wrong value for a past month?**
Enter the correct value with its date. That month on the Journey shows **Out of date**. Click **Refresh** to update it.

## Statements

**The import says the statement isn't supported.**
Statements issued by **NSDL** can't be read yet. Enter those holdings by hand. Scanned PDFs also can't be read.

**I imported an old statement and a fund I sold shows up.**
That's right for the past: you did hold it then. If a later statement you've imported doesn't list it, the review closes it on that statement's date for you. See [Importing older statements](09-import-statements.md#importing-older-statements). If you imported it before this was added, close it by hand on **Accounts → Holdings**.

**It says a holding will be closed, but I still own it.**
On **Changes & closures**, choose **Mark as missing** instead of confirming the closure. Joint holdings sometimes appear on only one person's statement.

## Glossary

| Word | Meaning |
|---|---|
| **CAS** | Consolidated Account Statement: one PDF listing all your funds or demat holdings |
| **Equity share %** | How much of one holding is equity. Optional, for mixed holdings such as NPS |
| **Holding** | One investment inside an account: a fund, a share or a balance |
| **Earmarked** | Money allocated to a goal |
| **Unallocated** | Money with no goal yet |
| **Annual commitments** | Yearly bills such as school fees and premiums, and the money set aside each month to pay them |
| **Sinking fund** | Another name for the money set aside for annual commitments |
| **SIP** | Systematic Investment Plan: a fixed amount invested every week or month |
| **Horizon** | How far away a goal is: Safety, Yearly bills, Short, Medium or Long term. Worked out from the target year |
| **Stale value** | A value not updated in over 90 days |
| **Cash in hand** | Cash kept outside a bank, recorded by where it's kept |
| **Frozen month** | A past month on the Journey that's locked so history doesn't change |
| **Step-up** | Raising a SIP by a percentage each year |

## Still stuck?

Open an issue on the project's GitHub page. Describe what you did and what you saw. **Never include account numbers, PAN, passwords or screenshots of real figures.**
