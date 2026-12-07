"""Population for rates per 100,000 people.

With data/source/population.xlsx (columns year, state, population, source): each year's own population.
  A state's figure is used only in years when that state existed with those boundaries (data/clean/states.xlsx).
  India's figure is the file's All India row for the year, or else the sum of the states.
Without it: Census 2011 (states.xlsx), cut to each state's boundaries in that year. Rates are then shown
  for the latest year only, because Census 2011 is far from the other years.
"""
from pathlib import Path
import pandas as pd
from names import state as norm

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / "data" / "source" / "population.xlsx"
COLS = ["year", "state", "population", "source"]


def periods():
    sts = pd.read_excel(ROOT / "data" / "clean" / "states.xlsx")
    sts["to_year"] = sts.to_year.fillna(9999)
    return sts


def read_file():
    """The population sheet with tidy columns and NCRB state names, or None when there is no file."""
    if not FILE.exists():
        return None
    p = pd.read_excel(FILE)
    p.columns = [str(c).strip().lower() for c in p.columns]
    p = p[[c for c in COLS if c in p.columns]].dropna(subset=["year", "state", "population"])
    p["state"] = p.state.map(norm).replace({"India": "All India"})
    p["year"] = p.year.astype(int)
    return p


def load():
    """dict(pop=f(state, year) -> population or None, by_year, label, source)."""
    sts = periods()

    def period(s, y):
        m = sts[(sts.state == s) & (sts.from_year <= y) & (sts.to_year >= y)]
        return m.iloc[0] if len(m) == 1 else None

    p = read_file()
    if p is None:
        def pop(s, y):
            m = period(s, y)
            return None if m is None else int(m.population_2011)
        return dict(pop=pop, by_year=False, label="per 100,000 people (Census 2011)", source="Census 2011")

    tbl = {(int(r.year), r.state): float(r.population) for r in p.itertuples()}

    def pop(s, y):
        if s == "All India":
            v = tbl.get((y, s))
            if v is not None:
                return v
            parts = [v for (yy, ss), v in tbl.items() if yy == y and ss != "All India"]
            return sum(parts) if parts else None
        return tbl.get((y, s)) if period(s, y) is not None else None

    src = "; ".join(sorted({str(x) for x in p.get("source", pd.Series(dtype=str)).dropna().unique()})) or "population.xlsx"
    return dict(pop=pop, by_year=True, label="per 100,000 people (population of that year)", source=src)
