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

Optionally choose **Paid from**: the bank account the bill is paid from. It appears in the list and under the bill on the Dashboard, so you can see at a glance which account pays what. It's only a label: it doesn't move or earmark any money. If that account isn't allocated to the Annual Commitments goal, the Dashboard marks the bill **Not in pool**, because the money it's paid from isn't counted as saved for these bills.

> **Don't add insurance premiums here.** Record each policy once, on the [Insurance](#insurance) tab. Its premium is already counted in your annual commitments, so adding it here as well would count it twice.

![The list of annual commitments](images/commitments-annual.png)

The app adds these up, together with the premiums from the Insurance tab, into the **Annual total**, and works out how much to **set aside each month** so the bills never surprise you. Below that it shows how much is **saved so far**.

> **After you pay one, change its Next due date** to the next time it's due. The app doesn't move dates forward by itself.

### How annual commitments work

"Annual commitments" is the name for your yearly bills **and** for the money you save to pay them. (Finance books call that money a *sinking fund*.) It fits together in these steps:

| Step | Where | Demo example |
|---|---|---|
| 1. List the yearly bills | Here, and on the Insurance tab | School fees ₹60,000 a quarter, society ₹36,000 a year, premiums ₹50,000 a year |
| 2. See the yearly total | The summary above the list | ₹4,46,000 a year |
| 3. Set aside the monthly amount | Your bank, by standing instruction | ₹37,167 a month |
| 4. Keep it somewhere, ideally one account with purpose **Annual Commitments** | [Accounts](04-add-accounts.md) | Sample Bank ••3333, plus part of a household account at Example Bank ••4444 |
| 5. Allocate that money to the **Annual Commitments** goal. The app does this for you when you save an account with that purpose | [Allocations](06-allocate-money.md) | ••3333 100%, ••4444 30% |
| 6. Optionally, set **Paid from** on each bill and policy | Here, and on the Insurance tab | School fees from ••3333; property tax from the salary account, which shows **Not in pool** |

The starter goal **Annual Commitments** takes the yearly total as its cost, so after step 5 the goal shows how much of this year's bills you've already saved for.

**Saved so far** is exactly what's allocated to that goal, from any account or investment, at the share you allocated. If 30% of a household account is for these bills, allocate 30% of it to the goal and that 30% counts. An account with the purpose Annual Commitments that isn't allocated doesn't count. (Only if you have no Annual Commitments goal at all does the app fall back to adding up accounts with that purpose.) You see that goal on the **Goals** page. The Dashboard lists the bills themselves in their own **Annual commitments** table instead. If you skip step 5, the Dashboard reminds you with an alert. The Dashboard's annual commitments table also shows, bill by bill, whether what you've saved will pay it on time: see [Will each bill be paid on time?](10-dashboard.md#will-each-bill-be-paid-on-time)


## Insurance

Record each policy's type, insurer, **sum insured**, **annual premium** and **next due** date. Tick **Employer-provided cover** for policies your employer pays for. These count towards your cover, but not towards your costs.

Every other active policy's **annual premium** is added to your annual commitments and to the amount to set aside each month. If you pay a premium monthly or quarterly, enter the total for the year. Like a bill, a policy can say which account it's **Paid from**.

![The list of insurance policies](images/commitments-insurance.png)

The Dashboard shows your total term and health cover, and warns you when a premium is due soon or overdue.

## Cash flow

Once a month, note each member's take-home income and the household's essential and other spending. The app works out your **savings rate** and shows it on the Journey.

![The monthly cash flow log](images/commitments-cashflow.png)
