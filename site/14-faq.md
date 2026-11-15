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
There isn't one in this app. Annual commitments are your yearly bills, and the money you save each month to pay them is called **Saved for annual commitments**. Elsewhere you may see that money called a *sinking fund*. Keep it in a bank account with the purpose **Annual Commitments** and allocate it to the Annual Commitments goal. See [How annual commitments work](07-cash-commitments.md#how-annual-commitments-work).

**Why does my Annual Commitments goal say "On track" when I haven't saved the full year's amount?**
Because that money gets spent during the year. The goal only needs what each bill should have built up by today, not the whole yearly total. See [You don't need the whole year's amount saved](07-cash-commitments.md#you-dont-need-the-whole-years-amount-saved).

**Where did the Tier box on a goal go?**
The app now works it out for you from the target year and calls it the **horizon**: Short term (up to 3 years), Medium term (4 to 7) or Long term (8 or more). It changes by itself as the years pass. See [How far away is the goal?](05-set-goals.md#how-far-away-is-the-goal-the-horizon)

**Can I fix a value I typed wrongly?**
Yes. Enter the right value with the **same date** on Update Values, and it replaces the wrong one.

**What if I enter a wrong value for a past month?**
Enter the correct value with its date. That month on the Journey shows **Out of date**. Click **Refresh** to update it.

## Statements

**The import says the statement isn't supported.**
Statements issued by **NSDL** can't be read yet. Enter those holdings by hand. Scanned PDFs also can't be read.

**It says a holding will be closed, but I still own it.**
On **Changes & closures**, choose **Mark as missing** instead of confirming the closure. Joint holdings sometimes appear on only one person's statement.

## Glossary

| Word | Meaning |
|---|---|
| **CAS** | Consolidated Account Statement: one PDF listing all your funds or demat holdings |
| **Holding** | One investment inside an account: a fund, a share or a balance |
| **Earmarked** | Money allocated to a goal |
| **Unallocated** | Money with no goal yet |
| **Annual commitments** | Yearly bills such as school fees and premiums, and the money set aside each month to pay them |
| **Sinking fund** | Another name for the money set aside for annual commitments |
| **SIP** | Systematic Investment Plan: a fixed amount invested every week or month |
| **Horizon** | How far away a goal is: Safety, Yearly bills, Short, Medium or Long term. Worked out from the target year |
| **Stale value** | A value not updated in over 90 days |
| **Frozen month** | A past month on the Journey that's locked so history doesn't change |
| **Step-up** | Raising a SIP by a percentage each year |

## Still stuck?

Open an issue on the project's GitHub page. Describe what you did and what you saw. **Never include account numbers, PAN, passwords or screenshots of real figures.**
