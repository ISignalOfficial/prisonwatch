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

ROOT = Path(__file__).resolve().parents[1]
C = ROOT / "data" / "clean"
OUT = ROOT / "site" / "assets" / "x"
OUT.mkdir(parents=True, exist_ok=True)

# page -> (clean file, category column, gender column or None, category order or None for biggest first in India's latest year)
PAGES = {
    "population": ("inmate_population", "inmate_type", "gender", ["Undertrials", "Convicts", "Detenues", "Others"]),
    "time": ("confinement_duration", "duration", "gender",
             ["Up to 3 months", "3 to 6 months", "6 to 12 months", "1 to 2 years", "2 to 3 years", "3 to 5 years", "Over 5 years"]),
    "education": ("education", "education", None,
                  ["Illiterate", "Below grade X", "Grade X to below graduation", "Graduate", "Technical degree or diploma", "Postgraduate"]),
    "age": ("age", "age_group", "gender", ["16 to 18", "18 to 30", "30 to 50", "Over 50"]),
    "religion": ("religion", "religion", None, ["Hindu", "Muslim", "Sikh", "Christian", "Others"]),
    "caste": ("caste", "caste", None, ["SC", "ST", "OBC", "Others"]),
    "offences": ("offences", "offence", None, None),
}
# shorter, plainer category names than the source sheets
RENAME = {
    "Up to 3 Months": "Up to 3 months", "3 to 6 Months": "3 to 6 months", "6 to 12 Months": "6 to 12 months",
    "1 to 2 Years": "1 to 2 years", "2 to 3 Years": "2 to 3 years", "3 to 5 Years": "3 to 5 years", "Above 5 Years": "Over 5 years",
    "Class X & above but below Graduation": "Grade X to below graduation", "Below Class X": "Below grade X", "Holding Tech. Degree/Diploma": "Technical degree or diploma",
    "Post Graduate": "Postgraduate",
    "16-18 years": "16 to 18", "18-30 years": "18 to 30", "30-50 years": "30 to 50", "50+ years": "Over 50",
}
GENDERS = ["Total", "Female", "Male", "Transgender"]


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
    # Census 2011 population for each state's boundaries in each year, for rates per lakh people
    sts = pd.read_excel(C / "states.xlsx")
    sts["to_year"] = sts.to_year.fillna(9999)
    sts["state"] = sts.state.replace({"All India": "India"})
    pop = {}
    for s in states:
        row = []
        for y in years:
            m = sts[(sts.state == s) & (sts.from_year <= y) & (sts.to_year >= y)]
            row.append(int(m.population_2011.iloc[0]) if len(m) == 1 else None)
        pop[s] = row
    data = dict(years=years, states=states, cats=order, genders=genders, d=d, pop=pop,
                notes={k: "; ".join(sorted(v)) for k, v in notes.items()})
    (OUT / f"{page}.js").write_text("window.X=" + isig(json.dumps(data, separators=(",", ":"), ensure_ascii=False)) + ";\n", encoding="utf-8")
    print(page, years[0], years[-1], len(states), "states", len(d), "series", (OUT / f"{page}.js").stat().st_size // 1024, "KB")


for page, args in PAGES.items():
    build(page, *args)
