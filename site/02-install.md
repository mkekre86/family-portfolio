---
title: "2. Install and open the app"
nav_order: 3
---

# 2. Install and open the app

[← Before you start](01-before-you-start.md) · Next: [First-time setup →](03-first-time-setup.md)

You do this once. It takes about 10 minutes.

## Step 1: Install Node.js

Node.js is a free program the app needs to run. You won't use it directly.

1. Go to [nodejs.org](https://nodejs.org).
2. Download the version marked **LTS** (the recommended one) for your computer.
3. Open the downloaded file and click through the installer, keeping all the default choices.

## Step 2: Download Family Portfolio

1. Open the project's [GitHub page](https://github.com/mkekre86/family-portfolio).
2. Click the green **Code** button, then **Download ZIP**.
3. Open the downloaded ZIP file. It creates a folder.
4. Move that folder somewhere permanent, such as **Documents**. Don't leave it in Downloads, where it might get cleaned up.

## Step 3: Start the app

| On a Mac | On Windows |
|---|---|
| Double-click **Start.command** in the folder | Double-click **start.bat** in the folder |

- **The first start takes a minute or two** while the app sets up its components. This needs the internet once. Later starts take a few seconds.
- Your browser opens the app at **http://127.0.0.1:4810**. This address is your own computer, not a website.
- **On a Mac, if you see "cannot be opened because it is from an unidentified developer":** right-click **Start.command**, choose **Open**, then click **Open** again. macOS remembers this, so you only do it once.

> Bookmark **http://127.0.0.1:4810** in your browser. While the app is running, the bookmark always opens it.

## Step 4: Stop the app when you're done (optional)

| On a Mac | On Windows |
|---|---|
| Double-click **Stop.command** | Double-click **stop.bat** |

Stopping saves everything and closes the app cleanly. You can also leave the app running all the time. It uses very little memory.

## Optional: put Start and Stop on your Desktop

**Mac:**
1. Right-click **Start.command** and choose **Make Alias**.
2. Drag the alias to your Desktop.
3. Do the same for **Stop.command**.

**Windows:**
1. Right-click **start.bat** and choose **Send to → Desktop (create shortcut)**.
2. Do the same for **stop.bat**.

## Want to look around first?

You can open the app filled with a made-up family's data to explore safely. Ask whoever set up your computer to run `npm run demo` in the app folder. The demo uses a separate file and never touches your real data.
