# Launch kit

## GitHub repository settings

- **Name:** `family-portfolio` (rename from `dashboard`; GitHub redirects the old URL for clones and links)
- **Description:** Private, offline family money tracker for Indian households. Link every rupee to a goal and see your journey month by month. Runs on your own computer.
- **Website:** https://mkekre86.github.io/family-portfolio/
- **Topics:** `personal-finance` `family-finance` `net-worth` `portfolio-tracker` `india` `mutual-funds` `cas` `sip` `goal-planning` `self-hosted` `privacy` `local-first` `offline-first` `sqlite` `nodejs`
- **Social preview:** upload `brand/social-preview.png` (Settings → General → Social preview)
- **Features:** Issues on, Discussions on (category "Q&A" and "Show your setup"), Wiki off, Private vulnerability reporting on
- **Release:** tag `v1.0.0` with the CHANGELOG entry as notes

## Launch posts

### Short (X, LinkedIn, WhatsApp groups)

> I built Family Portfolio: a free, open-source app that keeps your whole family's money in one place, links every rupee to a goal (retirement, school fees, emergency fund) and keeps a month-by-month record of your progress.
> It runs on your own computer. No cloud, no sign-up, no bank logins. It even reads your CAMS/KFintech/CDSL CAS statements.
> → github.com/mkekre86/family-portfolio

### Longer (r/IndiaInvestments, r/personalfinanceindia, Show HN)

**Title:** Family Portfolio – an offline, open-source tracker that links every rupee to a goal

For years our family's finances lived in one big spreadsheet that only I understood. It knew today's numbers but forgot last year's, and every new fund broke a formula.

So I built Family Portfolio. It is a small web app that runs only on your own computer:

- Record bank accounts, mutual funds, shares, PPF, FDs, loans, insurance, SIPs and cash for everyone in the household.
- Link each account to goals with percentage splits. Goal costs are inflation-adjusted, and it shows the monthly SIP needed.
- It keeps one snapshot per month automatically, so you can see your net worth and each goal over the years.
- Import CAS PDFs from CAMS, KFintech, MF Central and CDSL instead of typing values.
- Monthly, quarterly and annual review checklists, and a journal for decisions.

What it doesn't do: connect to your bank, give advice, or send anything over the internet. Only the last 4 digits of account numbers are stored, and PDFs are read in memory and never saved.

It is MIT-licensed, has no framework or build step, and comes with a demo (`npm run demo`) if you want to look around first. Feedback welcome, especially on CAS layouts it doesn't read yet.

## Where to share (in order)

1. r/IndiaInvestments and r/personalfinanceindia (check each subreddit's self-promotion rules first)
2. LinkedIn and personal WhatsApp groups
3. Show HN, on a weekday morning US time
4. Product Hunt, once there are a few GitHub stars and a short screen recording
