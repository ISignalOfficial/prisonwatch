"""Build one data file per explorer page: site/assets/x/<page>.js, read from data/clean.

Each file sets window.X = {
  years: [...], states: ["India", ...], cats: [...], genders: [...] or null,
  d: {"state|category|gender": [count per year, null where not available]},   gender is "Total" when the table has none
  notes: {"state|year": "note from the clean sheet"}
}
The "Total" category is kept in d so pages can show shares.
"""
import json


def isig(text):
    """ISignal style for names shown on the site: "and", not "&"."""
    return text.replace(" & ", " and ")

from pathlib import Path
import pandas as pd
from coverage import coverage
from rules import RULES
import population
import benchmarks

POP = population.load()
BENCH = benchmarks.load()

COVER = coverage()

ROOT = Path(__file__).resolve().parents[1]
C = ROOT / "data" / "clean"
OUT = ROOT / "site" / "assets" / "x"
OUT.mkdir(parents=True, exist_ok=True)

# page -> (clean file, category column, gender column or None, category order or None for biggest first in India's latest year)
# page -> breakdown in coverage.py
COVER_OF = {"time": "confinement", "education": "education", "age": "age", "religion": "religion", "caste": "caste", "offences": "offences"}
PAGES = {
    "population": ("inmate_population", "inmate_type", "gender", ["Undertrials", "Convicts", "Detenues", "Others"]),
    "time": ("confinement_duration", "duration", "gender",
             ["Up to 3 months", "3 to 6 months", "6 to 12 months", "1 to 2 years", "2 to 3 years", "3 to 5 years", "Over 5 years"]),
    "education": ("education", "education", None,
                  ["Illiterate", "Below Class 10", "Class 10 to below graduation", "Graduate", "Technical degree or diploma", "Postgraduate"]),
    "age": ("age", "age_group", "gender", ["16 to 18", "18 to 30", "30 to 50", "Over 50"]),
    "religion": ("religion", "religion", None, ["Hindu", "Muslim", "Sikh", "Christian", "Others"]),
    "caste": ("caste", "caste", None, ["SC", "ST", "OBC", "Others"]),
    "offences": ("offences", "offence", None, None),
}
# shorter, plainer category names than the source sheets
RENAME = {
    "Up to 3 Months": "Up to 3 months", "3 to 6 Months": "3 to 6 months", "6 to 12 Months": "6 to 12 months",
    "1 to 2 Years": "1 to 2 years", "2 to 3 Years": "2 to 3 years", "3 to 5 Years": "3 to 5 years", "Above 5 Years": "Over 5 years",
    "Class X & above but below Graduation": "Class 10 to below graduation", "Below Class X": "Below Class 10", "Holding Tech. Degree/Diploma": "Technical degree or diploma",
    "Post Graduate": "Postgraduate",
    "16-18 years": "16 to 18", "18-30 years": "18 to 30", "30-50 years": "30 to 50", "50+ years": "Over 50",
}
GENDERS = ["Total", "Female", "Male", "Transgender"]


_cd = pd.read_excel(C / "confinement_duration.xlsx", sheet_name="data")
_cd = _cd[(_cd.duration == "Total") & (_cd.gender == "Total")]
UT = {(("India" if r.state == "All India" else r.state), int(r.year)): r.count for r in _cd.itertuples()}


def build(page, file, cat, gcol, order):
    df = pd.read_excel(C / f"{file}.xlsx", sheet_name="data")
    df = df[~df.state.isin(["All States", "All UTs"])].copy()
    if file == "offences":   # single offences only, plus the grand total; group and memo totals would double count
        df = df[df.row_type.isin(["offence", "grand total"])].copy()
        df.loc[df.row_type == "grand total", "offence"] = "Total"
    df[cat] = df[cat].replace(RENAME)
    df["state"] = df.state.replace({"All India": "India"})
    if gcol is None:
        df["g"] = "Total"
    else:
        df["g"] = df[gcol]
    years = sorted(int(y) for y in df.year.unique())
    states = ["India"] + sorted(s for s in df.state.unique() if s != "India")
    genders = [g for g in GENDERS if g in set(df.g)] if gcol else None
    if order is None:
        last = df[(df.state == "India") & (df.year == years[-1]) & (df[cat] != "Total") & (df.g == "Total")]
        order = list(last.sort_values("count", ascending=False)[cat])
        order += sorted(set(df[cat]) - set(order) - {"Total"})
    d = {}
    for (s, c, g), grp in df.groupby(["state", cat, "g"]):
        by = dict(zip(grp.year.astype(int), grp["count"]))
        d[f"{s}|{c}|{g}"] = [None if pd.isna(by.get(y)) else int(by[y]) for y in years]
    # some tables leave out the Total row (inmate population has no Female/Male totals before 2016):
    # fill it from the categories, only where every category is present
    for s in states:
        for g in (genders or ["Total"]):
            parts = [d.get(f"{s}|{c}|{g}") for c in order]
            if any(p is None for p in parts):
                continue
            tot = d.setdefault(f"{s}|Total|{g}", [None] * len(years))
            for i in range(len(years)):
                if tot[i] is None and all(p[i] is not None for p in parts):
                    tot[i] = sum(p[i] for p in parts)
    notes = {}
    for _, r in df[df.note.notna()].iterrows():
        notes.setdefault(f"{r.state}|{int(r.year)}", set()).add(str(r.note))
    # population for rates per 100,000 people (population.py): each year's own, or Census 2011 for the latest year only
    pop = {s: [POP["pop"]("All India" if s == "India" else s, y) for y in years] for s in states}
    rate = dict(by_year=POP["by_year"], label=POP["label"], source=POP["source"], years=years if POP["by_year"] else [years[-1]])
    # population shares for caste and religion pages: India from benchmarks.xlsx, states only if census2011_groups.xlsx exists
    bd = {"caste": "Caste", "religion": "Religion"}.get(page)
    bench = None
    if bd and BENCH["india"].get(bd):
        bench = dict(label=BENCH["label"], source=BENCH["source"], places={"India": BENCH["india"][bd]})
        for st_, g in BENCH["states"].items():
            gg = {k: v for k, v in g.items() if k in BENCH["india"][bd]}
            if gg:
                bench["places"][st_] = gg
    # all undertrials in each place and year: a place with fewer than rules.SMALL_MIN is shown but not ranked (0 = rank all)
    ut = {s: [None if pd.isna(UT.get((s, y))) else int(UT.get((s, y))) for y in years] for s in states}
    cov = COVER.get(COVER_OF.get(page), {})
    data = dict(years=years, states=states, cats=order, genders=genders, d=d, pop=pop,
                coverage={str(y): c for y, c in cov.items()}, ut=ut, rules=RULES, rate=rate, bench=bench,
                bns=sorted(set(df[df.note.astype(str).str.contains("new BNS", na=False)][cat])),
                notes={k: "; ".join(sorted(v)) for k, v in notes.items()})
    (OUT / f"{page}.js").write_text("window.X=" + isig(json.dumps(data, separators=(",", ":"), ensure_ascii=False)) + ";\n", encoding="utf-8")
    print(page, years[0], years[-1], len(states), "states", len(d), "series", (OUT / f"{page}.js").stat().st_size // 1024, "KB")


for page, args in PAGES.items():
    build(page, *args)
