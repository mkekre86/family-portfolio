# Contributing to Family Portfolio

Thank you for helping. Family Portfolio is a small project kept deliberately simple, so a few rules matter more than usual.

## Ways to help

- **Report a bug** or **suggest a feature** using the [issue forms](../../issues/new/choose).
- **Improve the user guide** in `site/`. Plain Markdown; every page has a "Next" link to keep in order.
- **Help with statement formats** (see below). This is the most valuable contribution right now.
- **Fix a bug or build a feature.** For anything bigger than a small fix, open an issue first so we can agree on the approach.

## Help with statement formats

The CAS importer reads PDF statements from CAMS, KFintech, MF Central and CDSL. Only the CDSL-issued layout has been checked against real statements, and NSDL-issued statements are not supported yet.

**Never attach a real statement, even with names blacked out.** PDFs keep hidden text. Instead:

1. Run `npm run test:private` with your statements in the git-ignored `test/private/` folder.
2. If a layout fails, describe it in an issue: which issuer, which section fails, and the *shape* of the lines (for example `ISIN  Scheme name  Units  NAV  Value`) with every number and name replaced.
3. We turn that into a synthetic fixture in `test/fixtures/cas/`.

## Setting up

You need Node.js 20 or later.

```bash
npm install
npm test        # must pass before every pull request
npm run dev     # restarts on change; open http://127.0.0.1:4810
npm run demo    # made-up data in demo.db
```

Use a temporary data folder while testing so your own figures stay untouched:

```bash
FPT_DATA_DIR=$(mktemp -d) npm run dev
```

## Working on the user guide

The guide in `site/` is plain Markdown, published to GitHub Pages by `.github/workflows/pages.yml` whenever `site/` changes on `main`.

- Screenshots come from the demo app. After a screen changes, retake them with `npm run docs:screenshots` (needs Google Chrome). To retake only some, name them: `npm run docs:screenshots -- dashboard goals`.
- Preview the guide with `npm run docs:preview` and open http://127.0.0.1:4000/family-portfolio/. It needs Ruby 3.3 (`brew install ruby@3.3`; Ruby 4 is too new for GitHub Pages' Jekyll).

## How the code is organised

`CLAUDE.md` explains how the code is organised, and `FAMILY_PORTFOLIO_SPEC.md` is the requirements specification. Requirement IDs such as FR-12 or CT-24 come from the spec.

## Rules every change must follow

- **Money is whole paise** in the database and the API. Only the UI converts.
- **All formulas live in `server/calc.js`**, which has no database access.
- **No new dependencies** without discussing it in an issue first. The runtime limit is 6, and 5 are used.
- **No network requests.** The app must work fully offline. Vendor any front-end library into `public/vendor/`.
- **No full account, folio or PAN numbers** stored or logged. Only the last 4 characters and salted hashes.
- **User data never reaches `innerHTML`.** Build elements with `h()` from `public/js/lib.js`.
- **SQL is parameterised.**
- **Test fixtures are synthetic.** Real statements go only in the git-ignored `test/private/`.

## Pull requests

- Add tests with each change, named after the requirement ID where there is one.
- If a user could see the change, update the user guide (`site/`), its screenshots (`npm run docs:screenshots`), the demo data (`server/services/demo.js`) and the spec in the same pull request.
- Keep each screen module in `public/js/views/` under about 400 lines.
- Write commit messages that say what changed for the user, in the present tense: "Show whether each annual commitment will be paid on time".

## Code of conduct

Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).
