---
title: "4. Add your accounts"
nav_order: 5
---

# 4. Add your accounts

[← First-time setup](03-first-time-setup.md) · Next: [Set your goals →](05-set-goals.md)

Open **Accounts** in the left menu. It has five tabs:

| Tab | What goes here |
|---|---|
| **Bank** | Savings, salary and current accounts, FDs and RDs |
| **Cash** | Cash you keep outside a bank, one row for each place it's kept |
| **Investment** | Where investments are held: a demat account, an AMC folio, a broker, EPF, PPF or NPS |
| **Holdings** | What's inside those accounts: each fund, share, bond or EPF balance |
| **Liabilities** | Loans: home, car, personal and credit card |

> **Short on time?** If you have a CAS statement, add your **investment accounts** here, then go to [Import statements](09-import-statements.md). The import creates the holdings for you.

## Bank accounts

Click **Add Bank Account** and fill in:

- **Owner:** whose account it is.
- **Bank** and **Type:** for example Savings, Salary or Fixed Deposit.
- **Purpose:** what the account is used for, such as Salary, Emergency or **Annual Commitments**. Choose Annual Commitments for the account where you save each month for yearly bills like school fees and premiums. Saving it allocates the account to your Annual Commitments goal, and what's allocated to that goal shows as **Saved for annual commitments**. Money in other accounts counts too once you allocate it to the goal (see [How annual commitments work](07-cash-commitments.md#how-annual-commitments-work)).
  - **Emergency** and **Annual Commitments** accounts are allocated for you. When you save one and nothing is allocated from it yet, the app gives 100% of it to your Emergency Fund or Annual Commitments goal, and says so. You can change that on [Allocations](06-allocate-money.md). Accounts that already have an allocation are left as they are.
- **Last 4 characters:** only the last 4 digits, never the full number.
- **Maturity date:** for FDs and RDs only. The app reminds you before the deposit matures.
- **Nominee:** whether a nominee is registered. The app warns you about accounts without one.

![Adding a bank account](images/accounts-bank-add.png)

Your accounts then appear in a list. Elsewhere in the app, each account appears as **Owner - Bank - Type - Purpose - ••last 4**, so similar accounts are easy to tell apart.

![The list of bank accounts](images/accounts-bank.png)

## Cash in hand

Cash at home or in a wallet is part of what you own, so it belongs in the app. Open the **Cash** tab and click **Add Cash** once for each place you keep it:

- **Owner:** whose cash it is.
- **Kept at:** where it is, for example *Home safe*, *Wallet* or *Bank locker*. This is the name you'll see everywhere else.
- **Notes:** anything else worth remembering.

Then click **Count** on the row and enter the amount and the date you counted it. You can also enter new amounts on [Update Values](08-enter-values.md) with everything else.

![The list of places cash is kept](images/accounts-cash.png)

Cash counts towards **Gross assets** and **Net worth**, appears in the **Cash in hand** tile on the Dashboard and counts as Cash in the asset mix. You can allocate it to a goal on [Allocations](06-allocate-money.md), like a bank account.

Cash changes without a statement, so the app reminds you to count it. If a place hasn't been counted for **6 months**, the Dashboard shows an alert. To change how often, go to **Settings** and set **Remind me to count cash every (months)**.

## Investment accounts

An investment account is the **container**: a demat account, a mutual fund folio at an AMC, or your EPF account. Click **Add Investment Account**, then choose the owner, the type and the provider (broker, AMC or bank).

![The list of investment accounts](images/accounts-investment.png)

> If the account belongs to a child, tick **Minor account** and choose the guardian.

## Holdings

A holding is **one investment inside an account**, such as one mutual fund scheme, one share or your EPF balance. Click **Add Holding**:

- **Investment account:** the container it sits in.
- **Name:** the scheme or company name.
- **Instrument** and **Asset class:** for example Equity MF and Equity, or EPF and Debt.
- **Equity share %:** optional. For holdings that mix equity and debt, such as NPS or a hybrid fund. See [Set the equity share of an NPS account](#set-the-equity-share-of-an-nps-account).
- **Valued by:**
  - **Units × price:** for funds and shares. Each time, you enter units and NAV or price.
  - **Enter a value:** for EPF, PPF, NPS, gold and anything else with a single balance.
- **Owner:** leave it empty to use the account's owner. Change it only when the money really belongs to someone else, for example a child's fund held in a parent's account.
- **Maturity date:** for bonds and company FDs, so you get a reminder.

![Adding a holding](images/accounts-holding-add.png)

### Set the equity share of an NPS account

NPS money is spread across schemes: **E** is equity, **C** is company bonds and **G** is government bonds. The app stores one balance for the account, so tell it how much of that is equity:

1. Look at your latest NPS statement and find the share of your money in **Scheme E**. If it shows only amounts, divide the Scheme E amount by the total. For example, ₹3,00,000 in Scheme E out of ₹4,00,000 is 75%.
2. Go to **Accounts → Holdings** and click **Edit** on the NPS holding.
3. Type that figure in **Equity share %** and click **Save**.

![Setting the equity share of an NPS holding](images/accounts-nps-equity.png)

**If you leave it blank**, the app assumes a share from the asset class:

| Asset class | Counted as equity |
|---|---|
| **Equity** | 100% |
| **Hybrid** | The **Hybrid funds: equity share %** figure in Settings, 50% to start with |
| **Debt, Gold, Cash, Real Estate** or **Other** | 0% |

So an NPS account marked Equity counts as all equity until you fill this in. The form tells you what a blank means for the class you picked, and the Holdings list shows **assumed** next to NPS and hybrid holdings without their own figure.

The same field works for a hybrid fund: use the equity percentage from its factsheet. Update it when the mix changes, about once a year. The app uses the current figure for past dates too, but frozen Journey months don't change.

![The list of holdings](images/accounts-holdings.png)

**Example: EPF**
1. Add an investment account: Type EPF, Provider EPFO.
2. Add a holding inside it named "EPF balance", with Valued by set to **Enter a value**.
3. Enter its balance on the [Update Values](08-enter-values.md) page.

## Liabilities (loans)

Click **Add Liability** and enter the type, lender, rate, EMI and dates. You'll enter the **outstanding amount** on the Update Values page, so the app can show your net worth (what you own minus what you owe).

![The list of loans](images/accounts-liabilities.png)

## Closing or removing things

- **A fund you sold or redeemed:** use **Close** on the holding. Its history is kept, so past months stay correct.
- **A bank account you closed:** edit it and untick **Active**.
- **A place you no longer keep cash:** enter an amount of 0 if the cash moved elsewhere, then edit it and untick **Active**.
- **Delete** is only for mistakes. The app won't delete something that has history, and offers to deactivate it instead.
