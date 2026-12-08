---
title: "13. Keep your data safe"
nav_order: 14
---

# 13. Keep your data safe

[← The monthly routine](12-monthly-routine.md) · Next: [Help and FAQ →](14-faq.md)

## Where your data lives

All your data is in one folder: **FamilyPortfolioData**, in your home folder. It's separate from the app's folder, so it survives stopping, restarting and upgrading the app.

## Backups

The app backs itself up automatically:
- every time it starts
- before every import
- before any change to a frozen Journey month

The newest 20 backups are kept. To change that number, go to Settings → Household → **Backups to keep**.

Under **Settings → Backup & data** you can also:

| Button | Use it to |
|---|---|
| **Back up now** | Take an extra backup before a big change |
| **Export** (JSON, or CSV in a zip) | Keep a copy elsewhere, or open your data in a spreadsheet |
| **Restore** | Replace everything with a backup or an export. You must type **RESTORE** to confirm, and a backup of the current data is taken first |

![Settings, Backup & data tab](images/settings-backup.png)

> **Good habit:** once a month, copy the newest file from `FamilyPortfolioData/backups` to a USB drive, or to a cloud folder you trust.

## Privacy

- The app makes **no internet connections** and has no analytics.
- Only the **last 4 digits** of account, folio and policy numbers are stored.
- Statement PDFs and their passwords are **read and forgotten**. They're never saved.
- The data file **isn't encrypted**, so turn on **FileVault** on a Mac, or **BitLocker** on Windows.

## Use it on your phone at home

Normally only the computer running the app can open it. To use it from phones and tablets on your home Wi-Fi:

1. Go to **Settings → LAN mode**.
2. Click **Turn on** and choose a **PIN of 4 to 8 digits**.
3. Restart the app: Stop, then Start.
4. The LAN mode tab then lists the address to open on your phone. The app asks for the PIN.

![Settings, LAN mode tab](images/settings-lan.png)

The app adapts to the phone screen, with a menu bar at the bottom.

To open it like an app, add it to your home screen: in Safari tap **Share**, then **Add to Home Screen**; in Chrome on Android open the **⋮** menu and choose **Add to Home screen**. It gets the Family Portfolio icon. It still works only while you are on your home Wi-Fi and the computer is running the app.

![The Dashboard on a phone](images/phone-dashboard.png)

> Use LAN mode only on Wi-Fi you trust. Traffic on your home network isn't encrypted.

## Upgrading to a new version

1. Stop the app.
2. Download the new version and replace the old app folder with it. **Don't touch FamilyPortfolioData.**
3. Start the app. It backs up your data, then upgrades it by itself.
