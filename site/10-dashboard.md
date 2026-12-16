---
title: "10. Read your Dashboard"
nav_order: 11
---

# 10. Read your Dashboard

[← Import statements](09-import-statements.md) · Next: [Your Journey →](11-journey.md)

The Dashboard is your one-screen summary. Use the **Month** box at the top right to see any earlier month.

![The Dashboard](images/dashboard.png)

## The tiles

**Not sure what a tile means?** Point at it with the mouse, or tap it on a phone, and a one-line explanation appears. Tiles and column names with a dotted underline have one.

![A tile's explanation on hover](images/dashboard-tip.png)

| Tile | What it shows |
|---|---|
| **Net worth** | Everything owned minus everything owed |
| **Gross assets** | Bank balances, cash in hand and investments |
| **Liabilities** | Total outstanding on loans |
| **Bank total**, **Cash in hand** and **Investments** | The parts of gross assets. **Cash in hand** appears once you add a place under [Accounts → Cash](04-add-accounts.md#cash-in-hand) |
| **Earmarked** | Money allocated to a goal |
| **Unallocated** | Money without a goal yet. Aim for zero |
| **Monthly SIPs** | All active SIPs as a monthly amount. Weekly SIPs are converted |
| **Annual commitments** | Yearly bills and premiums, plus the monthly amount to set aside |
| **Saved for annual commitments** | Money allocated to the Annual Commitments goal, from any account and at its allocated share, with the goal's % funded below it. A household account allocated 30% to the goal adds 30% of its balance. See [How annual commitments work](07-cash-commitments.md#how-annual-commitments-work) |
| **Emergency fund** | How much is set aside compared with the target |
| **Term cover** and **Health cover** | Total sum insured, plus the next premium date |
| **Equity share** | How much of everything you own is in equity, with the equity to debt ratio below it. See [Equity vs debt](#equity-vs-debt) |
| **Stale values** | Money whose value is over 90 days old. Update it |

## Alerts

The app tells you what needs attention, so you don't have to go looking:
- premiums, fees and FDs coming up within your due-soon window, or overdue
- goals that have drifted from their equity target, or are close to their target year
- values not updated for over a month
- cash in hand that hasn't been counted for 6 months (you can change this in **Settings**), or has no amount yet
- accounts with no nominee, or new holdings with no goal
- an Annual Commitments account that isn't allocated to the Annual Commitments goal

## The goals table

Point at, or tap, any column name for a one-line explanation of it.

Under each goal's name, small grey text shows its **horizon**, such as **Long term**. It tells you how far away the goal is. See [How far away is the goal?](05-set-goals.md#how-far-away-is-the-goal-the-horizon)

![The goals table on the Dashboard](images/dashboard-goals.png)

**Example used below:** a goal costing **₹20 lakh today**, needed in **10 years**. Inflation is 10% a year, expected return 12% a year, and **₹5 lakh** is set aside.

| Column | What it means | Example |
|---|---|---|
| **Years left** | Target year minus this year | 10 |
| **Cost today** | What it would cost if paid today | ₹20,00,000 |
| **Target** | The cost in the target year, after inflation: cost today × (1 + inflation)^years | ₹51,87,485 |
| **Earmarked** | Money allocated to this goal | ₹5,00,000 |
| **Funded** | Earmarked ÷ Target, at today's value | 9.6% |
| **Projected** | What the earmarked money grows to by the target year, with nothing added | ₹15,52,924 |
| **Gap** | Target minus Projected | ₹36,34,561 |
| **SIP needed** | The monthly investment that closes the gap by the target year | ₹15,800 a month |
| **Current SIP** | Your active SIPs linked to this goal | e.g. ₹10,000 |
| **Equity** | Share of this goal's money in equity, worked out as in [Equity vs debt](#equity-vs-debt) | e.g. 70% |

In this example, ₹10,000 is less than the ₹15,800 needed, so the status is **SIP shortfall**. The statuses are explained in [Set your goals](05-set-goals.md#what-the-status-means).

The **Annual Commitments** goal isn't in this table, because yearly bills get a table of their own, described next. You can still see that goal on the **Goals** page.

## The annual commitments table

Below the goals, the Dashboard lists every yearly bill: each one from [Cash Commitments](07-cash-commitments.md#annual-commitments), plus each insurance premium you pay. The bill due soonest comes first. The line above the table shows the yearly total, how much to set aside a month, and how much is already saved: the money allocated to the **Annual Commitments** goal.

![The annual commitments table on the Dashboard](images/dashboard-annual.png)

| Column | What it means | Example |
|---|---|---|
| **Item** | The bill, with its category underneath. Premiums show the policy type and insurer | School fees |
| **How often** | How many times a year it's paid | Quarterly |
| **Each payment** | The amount paid each time | ₹60,000 |
| **A year** | Each payment × payments a year | ₹2,40,000 |
| **Set aside a month** | A year ÷ 12 | ₹20,000 |
| **Next due** | When the next payment is due. **Overdue** means the date has passed. After paying, move the date on in Cash Commitments | 05-Dec-2026 |
| **Covered?** | Whether the money saved for these bills will pay this one on time. Point at it to see the sums | Covered |

The **Total** row adds up the year and the monthly set-aside. It matches the **Annual commitments** tile.

### Which account pays each bill?

If you've set **Paid from** on a bill or policy in [Cash Commitments](07-cash-commitments.md#annual-commitments), the account appears under the bill's name, for example *Paid from Self - Sample Bank - Savings - Annual Commitments - ••3333*. A **Not in pool** badge means that account isn't allocated to the Annual Commitments goal, so its money isn't counted as saved for these bills. Either allocate the account (or part of it) on [Allocations](06-allocate-money.md), or pay the bill from an account that is.

### Will each bill be paid on time?

The **Covered?** column imagines paying your bills one after another, soonest first, out of what's **saved for annual commitments**. Each bill needs its own payment **plus every payment due before it** in the next 12 months, including the later instalments of quarterly or monthly bills. By the bill's due date you'll also have put aside the monthly amount for each whole month until then.

| It says | Meaning | What to do |
|---|---|---|
| **Covered** | What's saved today already pays this bill and the ones before it | Nothing |
| **On track** | Not yet, but it will be if you keep setting aside the monthly amount | Keep the monthly transfer going |
| **Short ₹X** | Even with the monthly set-aside, you'll be ₹X short when it's due | Move money in and allocate it to the Annual Commitments goal, or plan for the gap |
| **Add a due date** | The bill has no next due date, so it can't be placed | Add the date in Cash Commitments |

**Example:** you've saved ₹1,00,000 and set aside ₹10,000 a month. Quarterly school fees of ₹60,000 are due next month, and society dues of ₹36,000 in 8 months. Before the society dues you'll pay the fees three times (in months 1, 4 and 7). That's ₹60,000 × 3 + ₹36,000 = ₹2,16,000 needed, against ₹1,00,000 + 8 × ₹10,000 = ₹1,80,000. The society dues show **Short ₹36,000**. The first fee instalment shows **Covered**, because ₹1,00,000 saved already pays it.

An overdue bill counts only what's saved today. Once you pay a bill, move its **Next due** date on, and the column recalculates.

## Equity vs debt

This card shows how your whole family portfolio is split, for example **55 : 45**, with the rupee amounts and a table of where the money is.

![Equity vs debt card](images/dashboard-equity.png)

| Counted as equity | Counted as debt |
|---|---|
| Shares, equity mutual funds, index funds and ETFs | EPF, PPF, bonds, FDs, debt and liquid funds |
| The equity part of NPS and hybrid funds | The rest of NPS and hybrid funds |
| | Bank balances, cash in hand, gold, property and anything else |

So the two sides always add up to your **gross assets**. Cash and gold aren't really debt investments. They're on that side because they aren't equity, which keeps the question simple: how much of what we own moves with the share market?

**Some equity shares may be assumed.** If an NPS or hybrid holding has no **Equity share %**, the app goes by its asset class: 100% for Equity, your Settings figure (50% to start with) for Hybrid, and 0% for the rest. The card lists each of these holdings and what was assumed. To use the real figure, see [Set the equity share of an NPS account](04-add-accounts.md#set-the-equity-share-of-an-nps-account).

The same shares are used for each goal's **Equity** column and for the alert when a goal drifts from its equity target.

**Further down** the Dashboard, two breakdowns show your money **by owner** and **by asset class**.
