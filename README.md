# PrisonWatch by ISignal

A data site on undertrial prisoners in India, built from Prison Statistics India (National Crime Records Bureau), 1998 to 2024, with Census 2011 population for rates.

## Folders

| Folder | What it holds |
|---|---|
| `site/` | The website. Everything in this folder is published. |
| `site/assets/` | `site.css` (all styles), `site.js` (chart helpers), `explore.js` (explorer pages), `data.js` (homepage data) |
| `site/assets/x/` | One data file per explorer page (age, caste, education, offences, population, religion, time) |
| `site/data/` | The clean Excel files readers can download from each page |
| `data/updated/` | Source sheets, one per topic, typed from the NCRB tables |
| `data/clean/` | Clean sheets made by `scripts/clean_data.py` |
| `scripts/` | Python scripts that turn the source sheets into the site's data files |

## See the site on your computer

```
cd site
python -m http.server 8766
```

Then open http://localhost:8766.

## Update the data

Needs Python 3 with `pandas` and `openpyxl` (`pip install pandas openpyxl`).

1. Add the new rows to the sheets in `data/updated/`. Keep the same columns and the same state and category names as the rows already there.
2. Run, from the project folder:
   ```
   python scripts/clean_data.py
   python scripts/build_home_data.py
   python scripts/build_explore_data.py
   ```
3. Copy the files in `data/clean/` to `site/data/`.
4. Update the year and totals written in the page text (search the `site/*.html` files for the old year).
5. Change `?v=` on the asset links in every `site/*.html` file to the next number, so browsers load the new files.
6. Check the pages on your computer, then commit and push.

## Publishing

Every push to the `main` branch publishes `site/` to GitHub Pages through `.github/workflows/pages.yml`. In the repository's Settings, under Pages, the source must be set to "GitHub Actions".

To make a change, work on a new branch and open a pull request. The site updates once the pull request is merged into `main`.
