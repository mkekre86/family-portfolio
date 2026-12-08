# Family Portfolio brand guide

One page that keeps the logo, colours, words and tone consistent across the app, the README, the user guide and any launch post.

## Positioning

**For** Indian households who want to see all their money in one place and know whether it is enough for the things that matter,
**Family Portfolio is** a free, open-source app that runs on their own computer
**that** links every rupee to a goal and keeps a month-by-month record of the family's journey,
**unlike** spreadsheets (which forget history and break) and cloud money apps (which want your data and your logins).

### Who it is for

| Audience | What they care about | What we lead with |
|---|---|---|
| The family's "money person" (primary) | One view of everything, less spreadsheet work, peace of mind | "Every rupee linked to a goal", the Dashboard screenshot |
| Their spouse or partner | Is the family on track? Simple answers | Goal progress, plain-language alerts |
| Privacy-minded professionals | Not handing statements and logins to a startup | "Runs on your computer. No cloud, no sign-up, no tracking." |
| Developers and contributors | Small, readable code they can extend | No framework, no build step, 140+ tests, spec-driven |

### The three messages

1. **Every rupee has a job.** Accounts are allocated to goals such as retirement, education and the emergency fund.
2. **See the journey, not just today.** One snapshot a month, kept automatically, so progress is visible over years.
3. **Your money, your computer.** No cloud, no account, no analytics. Statements are read in memory and never stored.

### Taglines

- Primary: **Every rupee your family owns, linked to a goal, tracked month by month.**
- Short (social, badges): **Your family's money, on your own computer.**
- Proof line: **Runs on your computer · No cloud · Free & open source**

## Name

- Product name: **Family Portfolio**. Write it in full, title case, two words. Not "FamilyPortfolio", "FP" or "Family Portfolio Tracker" in public copy (the longer name stays in the spec and code).
- Repository name: `family-portfolio`.

## Logo

The mark is a **roof** (the household) over a **rising line** (the journey) that ends in a **gold dot** (the goal).

| File | Use |
|---|---|
| `logo-mark.svg` | App icon, avatars, anywhere square |
| `logo-mark-mono.svg` | One-colour uses; takes the text colour (`currentColor`), e.g. the app's sidebar |
| `logo-horizontal.svg` | README header and docs on light backgrounds |
| `logo-horizontal-dark.svg` | Same on dark backgrounds |
| `favicon.svg` | Browser tab; simplified, thicker strokes for 16–32 px |
| `icons/*.png` | Fallback favicons, Apple touch icon, web app manifest (192, 512, maskable 512) |
| `social-preview.png` | GitHub social preview, 1280×640; also for launch posts |

Rules:
- Keep clear space around the mark of at least a quarter of its width.
- Don't recolour the tile, rotate it, add shadows or put the gold dot anywhere else.
- Below 24 px use `favicon.svg`, not the full mark.
- The wordmark uses the system font, the same as the app. There is no custom typeface to license or ship.

## Colour

Taken from the app's own palette (`public/css/app.css`), so the brand and product look like one thing.

| Name | Hex | Use |
|---|---|---|
| Portfolio Blue | `#1c5fb0` | Logo tile, links, primary buttons |
| Ink Navy | `#12355f` | Wordmark and headlines on light backgrounds |
| Goal Gold | `#f5b21b` | The goal dot only, and rare highlights. Never for text |
| Paper | `#f4f4f1` | Light backgrounds |
| Night | `#121211` | Dark backgrounds |
| Chart Blue | `#2a78d6` | Feature icons in Markdown |

## Feature icons

`feature-icons/` has 12 line icons on a 24 px grid, 2 px round strokes, drawn in `currentColor`. `feature-icons/blue/` has copies in Chart Blue for Markdown, where `currentColor` doesn't work.

accounts · goals · allocate · commitments · update-values · import · journey · reviews · family · private · offline · backup · settings · more

`settings` and `more` were added for the app's menus in the same style. The app uses copies in `public/icons/feature/`; keep them identical to these (a test checks).

## Voice

- Plain words a non-finance spouse understands. "Money set aside for school fees", not "earmarked corpus".
- Calm and factual. No hype, no fear ("Are you losing money?"), no promises of returns.
- Always honest about limits: it doesn't connect to banks, doesn't give advice, and the database isn't encrypted.
- Indian context first: rupees, lakhs and crores, SIPs, CAS statements, PPF.
- Never say the app gives investment advice. Use: "It calculates and shows the numbers; the decisions stay yours."
