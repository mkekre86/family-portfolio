---
title: "7. Cash commitments"
nav_order: 8
---

# 7. Cash commitments

[← Allocate money to goals](06-allocate-money.md) · Next: [Enter values →](08-enter-values.md)

**Cash Commitments** is where you record money that goes out regularly: SIPs, yearly bills, insurance premiums, and your monthly income and spending.

> **Good to know:** these entries are **plans**. They never change account balances or investment values by themselves. Values change only when you [enter values](08-enter-values.md) or [import a statement](09-import-statements.md).

## SIPs

Click **Add SIP**.

![Adding a SIP](images/commitments-sip-add.png)

| Field | What to enter |
|---|---|
| **Owner** | Whose SIP it is |
| **SIP into** | **Mutual Fund** or **Stock** |
| **Fund or stock name** | For example "Sample Nifty 50 Index Fund" |
| **Frequency** | **Monthly** or **Weekly** |
| **Amount per instalment** | The amount of each debit, for example ₹1,000 a week |
| **Debit day** | Day of the month for monthly SIPs, or the weekday for weekly ones |
| **Goal** | Which goal the SIP is for. This feeds the goal's **Current SIP** |
| **Debit bank account** | The account the money leaves from. The SIP list shows it in full, for example "Self - Sample Bank - Salary - Salary - ••1111", so you can see whose account pays |
| **Holding** | Optional link to the investment the SIP buys |
| **Annual step-up %** | If you raise the SIP every year |

A weekly SIP counts as a monthly amount everywhere else: **weekly amount × 52 ÷ 12**. For example, ₹1,000 a week counts as ₹4,333 a month.

The SIP list shows each SIP's **debit account**, which includes the owner's name. A SIP without a debit account shows **Not set**, with the SIP owner in brackets.

![The list of SIPs](images/commitments-sips.png)

## Annual commitments

These are big regular payments that aren't monthly: school fees, society maintenance, property tax, subscriptions. Enter each with its **amount per payment**, **frequency** and **next due** date.

> **Don't add insurance premiums here.** Record each policy once, on the [Insurance](#insurance) tab. Its premium is already counted in your annual commitments, so adding it here as well would count it twice.

![The list of annual commitments](images/commitments-annual.png)

The app adds these up, together with the premiums from the Insurance tab, into the **Annual total**, and works out how much to **set aside each month** so the bills never surprise you. Below that it shows how much is **saved so far**, how much you **should have saved by now**, and what's **due in the next 90 days**.

> **After you pay one, change its Next due date** to the next time it's due. The app doesn't move dates forward by itself.

### How annual commitments work

"Annual commitments" is the name for your yearly bills **and** for the money you save to pay them. (Finance books call that money a *sinking fund*.) It fits together in five steps:

| Step | Where | Demo example |
|---|---|---|
| 1. List the yearly bills | Here, and on the Insurance tab | School fees ₹60,000 a quarter, society ₹36,000 a year, premiums ₹50,000 a year |
| 2. See the yearly total | The summary above the list | ₹3,26,000 a year |
| 3. Set aside the monthly amount | Your bank, by standing instruction | ₹27,167 a month |
| 4. Keep it in one account with purpose **Annual Commitments** | [Accounts](04-add-accounts.md) | Sample Bank ••3333 |
| 5. Allocate that account to the **Annual Commitments** goal | [Allocations](06-allocate-money.md) | 100% to Annual Commitments |

If you deleted the starter goal, add it back on [Goals](05-set-goals.md): click **Add goal** and set **How is the cost set?** to **From annual commitments**. Until then, the Dashboard reminds you with an alert.

#### You don't need the whole year's amount saved

This money fills up every month and empties each time a bill is paid, so it's never meant to hold the full yearly total. Instead, the app works out what you **should have saved by now**: each bill builds up evenly from one payment to the next.

**Example:** school fees of ₹60,000 are paid every quarter (about 91 days). With the next payment due in 20 days, about 71 of the 91 days have passed, so you should have about **₹46,800** saved for them.

| Situation | Should have saved for that bill |
|---|---|
| Due date already passed | The full amount (pay it, then move its Next due date forward) |
| Just paid, next due a full cycle away | Nothing yet |
| No Next due date entered | Half the amount. Add the date for a better figure |

The **Annual Commitments** goal compares your savings with this figure. It's **On track** when you have at least that much, even though it's less than the yearly total. Its **SIP needed** is simply the monthly set-aside.

The Dashboard warns you if bills due within your due-soon window can't be paid from what's saved plus the monthly set-aside still to come before they're due.

A **One-time** commitment counts only in the 12 months before it's due. After its date passes, the app reminds you to mark it inactive.

The starter goal **Annual Commitments** takes the yearly total as its cost, so after step 5 the goal shows how much of this year's bills you've already saved for. If you skip step 5, the Dashboard reminds you with an alert.


## Insurance

Record each policy's type, insurer, **sum insured**, **annual premium** and **next due** date. Tick **Employer-provided cover** for policies your employer pays for. These count towards your cover, but not towards your costs.

Every other active policy's **annual premium** is added to your annual commitments and to the amount to set aside each month. If you pay a premium monthly or quarterly, enter the total for the year.

![The list of insurance policies](images/commitments-insurance.png)

The Dashboard shows your total term and health cover, and warns you when a premium is due soon or overdue.

## Cash flow

Once a month, note each member's take-home income and the household's essential and other spending. The app works out your **savings rate** and shows it on the Journey.

![The monthly cash flow log](images/commitments-cashflow.png)
