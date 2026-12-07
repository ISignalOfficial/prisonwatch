# PrisonWatch by ISignal

PrisonWatch is a project of [ISignal](https://www.isignal.in/). Live site: <https://isignalofficial.github.io/prisonwatch/>.

It tracks undertrial prisoners in India: people held in jail whose cases have not yet been decided by a court. The site shows how many undertrials there are, where they are held, how long they wait, who they are and what they are charged with, for every year from 1998 to 2024.

The data comes from Prison Statistics India (PSI), published by the National Crime Records Bureau (NCRB). NCRB counts prisoners on one day, 31 December.

## What is on the site

The site is plain HTML, CSS and JavaScript in `site/`, with D3 for charts. There is no build step for the pages themselves; the data files they read are built by the scripts in `scripts/`.

| Page | File | What it does |
|---|---|---|
| Home | `index.html` | The national picture: headline numbers, trend, map, and a short section on each topic. Every number and sentence is generated from the data. |
| Topic pages | `population.html`, `time.html`, `education.html`, `age.html`, `religion.html`, `caste.html`, `offences.html` | One explorer per topic: a trend, a breakdown over time and a state map, with counts, shares and (latest year) rates. Extra filters sit under "More options". |
| Places | `place.html` | One page per state, UT or India: every measure for the latest year, its rank among states and its trend. |
| Compare | `compare.html` | Up to four states side by side, measure by measure, with India for reference. |
| Rankings | `rankings.html` | All states ranked on one measure. |
| Methods | `methods.html` | What the figures count, coverage of each breakdown by year, breaks in the series, rates, benchmarks, corrections and the update log. |
| Data | `data.html` | Every cleaned file to download, with its columns, years and notes. |
| Data desk | `admin/` | For editors: upload new sheets, check them, publish (see below). Not linked from the menu. |

**The chosen state.** Picking a state (menu or search) sets it for the whole site. It is kept in the address (`#state=Bihar`), in every link to another page, and in this browser (localStorage), so shared links open on the same state.

**Tools on every chart.** The "⋯" menu gives the table, a CSV of exactly what is drawn, an image, a link to the current view (with embed code on topic pages) and a citation (text and BibTeX). Tooltips are on every chart.

## How the data is built

```
data/source/<topic>.xlsx      sheets as typed from PSI (the data desk replaces these)
        │  scripts/clean_data.py      one format, fixed names, corrections noted
        ▼
data/clean/<topic>.xlsx       year, state, state_type, <category>, count, share_pct, note (+ a notes sheet)
        │  build_home_data.py      → site/assets/data.js      (home)
        │  build_explore_data.py   → site/assets/x/<page>.js  (topic pages)
        │  build_measures.py       → site/assets/measures.js  + site/data/prisonwatch_state_measures_<year>.csv
        │  build_docs.py           → site/assets/docs.js      (Methods, Data) + data/update_log.json
        ▼
site/                          published by .github/workflows/pages.yml on every push to main
```

`python scripts/update.py` runs all of this: it checks the source sheets, rebuilds, copies the clean files to `site/data/`, bumps the `?v=` number on every asset so browsers fetch the new files, and writes `data/report.json`. `python scripts/update.py --check` only checks. Never hand-edit the generated `.js` files.

Optional source sheets, used when present: `population.xlsx` (population of each state every year), `benchmarks.xlsx` (each group's share of India's population), `census2011_groups.xlsx` (the same for each state).

## Data rules

The numbers are in `scripts/rules.py`; pages read them from the data files, so a change there needs only a rebuild.

- **Never invent data.** A blank stays blank, with the reason in the note column. Corrections to NCRB's tables are listed in the note column and on Methods.
- **Coverage.** Caste, religion, education, age and time held count only states that reported them. When the reporting states hold less than 95% of undertrials (`COVER_MIN`), the year is drawn hollow, and changes are worked out only over states that reported both years.
- **Breaks.** NCRB published no religion or caste figures for 2016: lines leave a gap and never join 2015 to 2017. From 2024 (`BNS_YEAR`) offences combine the IPC and the BNS, marked with a dashed "IPC + BNS" line.
- **Boundaries.** Each state is shown as it was that year (Telangana from 2014; Chhattisgarh, Jharkhand and Uttarakhand from 2001; Ladakh from 2020; Dadra and Nagar Haveli and Daman and Diu merged from 2020). Maps shade a state with its parent before it was formed.
- **Rates.** Undertrials per 100,000 people. Without a population file they use Census 2011, cut to each state's boundaries, and are shown for the latest year only; counts and shares are shown for every year. Undertrials are counted where they are held, not where they live.
- **Small places.** A place with fewer than 500 undertrials in a year (`SMALL_MIN`) is shown but not ranked, and never named in an automatic "highest" or "lowest" heading.
- **Benchmarks.** Caste and religion charts for India show each group's share of the population (Census 2011) as a dashed line. There is none for OBC, "Others" or single states.
- **Wording.** Generated text uses "per 100,000", "and" rather than "&", "Class 10", and spells out Union Territory.

## Updating the data

1. An editor opens the data desk, signs in, and uploads the changed sheets. They go to a `data-update` branch.
2. The "Check data" workflow (`.github/workflows/check-data.yml`) runs `update.py` on that branch and writes a report.
3. The desk shows the report. Publish merges the branch into main, which runs "Publish site"; Discard deletes the branch.

The rules for preparing sheets are on the desk page itself.

## Data desk sign-in

The data desk (`site/admin/`) lets an editor upload new NCRB sheets, check them and publish them. Editors sign in with GitHub through a **GitHub App** that is installed on this repository only. The sign-in gives a token that:

- works on `ISignalOfficial/prisonwatch` and no other repository;
- can only read and write files (Contents) and read workflow runs (Actions);
- can never do more than the person signing in could do on the repository;
- expires after eight hours, is kept only in the browser tab (sessionStorage), and is cancelled when the editor signs out.

The app's client secret lives in a small Cloudflare Worker (`worker/signin.js`), never in the site.

### 1. Create the GitHub App

1. Sign in to GitHub as an owner of the ISignalOfficial organisation.
2. Go to **Organisation Settings → Developer settings → GitHub Apps → New GitHub App**.
3. **GitHub App name:** `PrisonWatch data desk`.
4. **Homepage URL:** `https://isignalofficial.github.io/prisonwatch/`.
5. **Callback URL:** `https://<worker-name>.<your-subdomain>.workers.dev/callback`. If the Worker does not exist yet, put a placeholder and come back after the Cloudflare steps.
6. Tick **Expire user authorization tokens**. Leave **Request user authorization (OAuth) during installation** and **Enable Device Flow** unticked.
7. **Webhook:** untick **Active**.
8. **Repository permissions:**
   - **Contents: Read and write** (upload sheets, make the data-update branch, merge it into main, delete it);
   - **Actions: Read-only** (watch the Check data and Publish site runs);
   - **Metadata: Read-only** (GitHub sets this itself).
   - Leave everything else at **No access**. Publishing merges the branch directly, so **Pull requests** is not needed.
9. **Organisation permissions** and **Account permissions:** leave all at **No access**.
10. **Where can this GitHub App be installed?** Choose **Only on this account**.
11. Press **Create GitHub App**.
12. On the app's page, copy the **Client ID**.
13. Press **Generate a new client secret** and copy it straight into Cloudflare (step 2.5). GitHub shows it only once. Do not save it anywhere else.

### 2. Set up the Cloudflare Worker

1. Sign in to the Cloudflare dashboard.
2. Go to **Workers & Pages → Create → Create Worker**. Name it, for example `prisonwatch-signin`, and press **Deploy**.
3. Press **Edit code**, replace everything with the contents of `worker/signin.js`, and press **Deploy**.
4. Copy the Worker's address, for example `https://prisonwatch-signin.<your-subdomain>.workers.dev`.
5. Open **Settings → Variables and secrets** and add:
   - `GITHUB_CLIENT_ID` (type **Text**): the Client ID from step 1.12;
   - `GITHUB_CLIENT_SECRET` (type **Secret**): the client secret from step 1.13;
   - `DESK_URL` (type **Text**): `https://isignalofficial.github.io/prisonwatch/admin/`.
6. Press **Deploy** so the Worker picks up the settings.

### 3. Connect the pieces

1. Back on the GitHub App's page (**General**), set the **Callback URL** to the Worker address followed by `/callback`, and press **Save changes**.
2. On the app's page, open **Install App** and press **Install** next to ISignalOfficial.
3. Choose **Only select repositories**, pick **prisonwatch**, and press **Install**.
4. In `site/admin/admin.js`, set `SIGNIN` to the Worker address, with no slash at the end, for example `const SIGNIN = 'https://prisonwatch-signin.<your-subdomain>.workers.dev';`. Commit and push.
5. Give each editor's GitHub account **Write** access: **Repository → Settings → Collaborators and teams**.

### 4. Test it

1. Open `https://isignalofficial.github.io/prisonwatch/admin/` and press **Sign in with GitHub**.
2. GitHub asks you to authorise **PrisonWatch data desk**. It should list read access to metadata and actions, and read and write access to code, on prisonwatch only.
3. After you approve, the desk should show "Signed in as …" and an address bar ending in `/admin/`, with no `#token`.
4. Press **Sign out**. Under **GitHub → Settings → Applications → Authorized GitHub Apps**, the app should no longer show a live session for you.

### 5. Remove the old OAuth app

The desk used to sign in through an OAuth app that asked for the `public_repo` scope. That scope lets a token write to every public repository of the person who signs in. Once the test in step 4 works, nothing uses the old OAuth app any more:

1. Go to **Organisation Settings, or your personal Settings → Developer settings → OAuth Apps**, open the old PrisonWatch sign-in app, and press **Delete application**. This also cancels every token it ever issued.
2. Editors who signed in with it can also remove it under **Settings → Applications → Authorized OAuth Apps**.
