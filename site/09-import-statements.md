---
title: "9. Import statements"
nav_order: 10
---

# 9. Import statements

[← Enter values](08-enter-values.md) · Next: [Read your Dashboard →](10-dashboard.md)

Instead of typing every fund's units and NAV, you can upload your **CAS statement (PDF)**. The app reads it and **proposes** changes. Nothing is saved until you approve.

Open **Import** in the left menu.

![The Import page](images/import.png)

## Which statements work?

| Works | Doesn't work yet |
|---|---|
| CAS from **CAMS**, **KFintech** or **MF Central**, detailed or summary | CAS **issued by NSDL** (enter those holdings by hand) |
| CAS from **CDSL**, including demat shares, bonds and mutual funds | Scanned or photographed statements |

## Step 1: Upload

1. Under **Statement PDF**, choose the file.
2. Type the PDF's password, if it has one.
3. To add more, click **Add another file**. You can add one statement per person.
4. Click **Read statements**.

The app reads the PDF in memory and **never saves the file or its password**.

## Step 2: Review

The review page groups the proposed changes into tabs.

**Owners to map:** the first time, the app asks which household member the person on the statement is. Choose the member, leave **Remember this for future imports** ticked, and click **Approve**. Next time this happens automatically.

![Mapping the statement's investor to a household member](images/import-review-owners.png)

**The other tabs:**

| Tab | What it shows | What to do |
|---|---|---|
| **New holdings** | Funds or shares not in the app yet | Check the instrument and asset class, then click **Approve**. New holdings start **unallocated**, so give them a goal afterwards. The asset class also decides how much counts as equity, see below |
| **Updates** | New units, NAV and value for holdings you already have | Usually safe. **Approve all safe items** handles these |
| **Changes & closures** | Holdings that disappeared from the statement, for example sold or switched. When you import an **older** statement, also funds in it that a later statement you already imported doesn't list | Say whether each one was closed, switched to another fund, or should be marked missing. Funds from an older statement are already set to close, see below |
| **Conflicts** | Something that doesn't add up | Read the explanation and decide |
| **Warnings** | Things the app noticed but can't fix, such as a blank value on the statement | Read them, then fix by hand if needed |

![The New holdings tab during a review](images/import-review.png)

### Importing older statements

You can import older statements to fill in your history, in any order. An older statement may list a fund you've since sold. The app adds it, so past months include it. If a later statement you've already imported doesn't list it, the app knows it was gone by then. **Changes & closures** then says, for example: *"Fund X is not in your later statement of 31-Aug-2026, so it was sold or moved by then."*

- It's **approved already**, so the fund closes on that later statement's date. Today's totals don't change.
- If you know when you sold it, change the **Closing date** to that date and click **Approve**. It must be after the older statement's date.
- If you still hold it, click **Reject**. The fund stays open.

**Equity or debt?** A new fund counts as equity by its **asset class**: Equity is 100%, Hybrid is your Settings figure (50% to start with), and anything else is 0%. If a fund is a mix, set its exact [Equity share %](04-add-accounts.md#set-the-equity-share-of-an-nps-account) after the import. A fund you switch into is a new holding, so set its share again.

**NPS isn't read from these statements.** Add it by hand under **Accounts → Holdings**, with its Equity share %.

## Step 3: Commit

When nothing is left to decide, click **Commit**. The values are saved with the statement's date, and this month's Journey updates.

## Made a mistake?

Every import is listed under **Import history** on the Import page. **Revert** undoes that whole import exactly. A backup is also taken automatically before every import.

## What imports never change

An import updates only **units, price, value and status**. It never changes an owner, a goal allocation, a confirmed asset class, an **Equity share %** you typed, or your notes. Your decisions stay yours.

## Coming from a spreadsheet?

If you kept your family's finances in the Family Portfolio Excel workbook, use **One-time Excel import** at the bottom of the Import page. Click **Preview**, fix anything it lists, then click **Import these rows**.
