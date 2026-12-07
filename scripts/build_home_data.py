"""Build site/assets/data.js (year-wise series for the homepage) from data/clean."""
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

ROOT = Path(__file__).resolve().parents[1]
C = ROOT / "data" / "clean"


def load(name):
    return pd.read_excel(C / f"{name}.xlsx", sheet_name="data")


def india(df):
    return df[df.state == "All India"]


def share(df, col, cats, years=None):
    """Share (%) of `cats` in the sum of reported categories, by year. None where not published."""
    d = india(df)
    d = d[d[col] != "Total"]
    out = []
    for y, g in d.groupby("year"):
        tot = g["count"].sum(min_count=1)
        part = g[g[col].isin(cats)]["count"].sum(min_count=1)
        v = None if pd.isna(tot) or pd.isna(part) or tot == 0 else round(part / tot * 100, 1)
        out.append([int(y), v])
    return out


dur = india(load("confinement_duration"))
dur = dur[dur.gender == "Total"]
tot = dur[dur.duration == "Total"].set_index("year")["count"]
over = dur[dur.duration.isin(["1 to 2 Years", "2 to 3 Years", "3 to 5 Years", "Above 5 Years"])].groupby("year")["count"].sum()
trend = [[int(y), int(v)] for y, v in tot.items()]
over1 = [[int(y), round(over[y] / tot[y] * 100, 1)] for y in tot.index]

pop = load("inmate_population")
pi = india(pop)
ut = pi[(pi.inmate_type == "Undertrials")].pivot_table(index="year", columns="gender", values="count")
allp = pi[(pi.inmate_type == "Total") & (pi.gender == "Total")].set_index("year")["count"]
ut_share = [[int(y), round(ut.loc[y, "Total"] / allp[y] * 100, 1)] for y in ut.index]
women = [[int(y), round(ut.loc[y, "Female"] / ut.loc[y, "Total"] * 100, 1)] for y in ut.index]

edu = share(load("education"), "education", ["Illiterate", "Below Class X"])
caste = load("caste")
sc, st = share(caste, "caste", ["SC"]), share(caste, "caste", ["ST"])
muslim = share(load("religion"), "religion", ["Muslim"])
age = load("age")
age = age[age.gender == "Total"]
young = share(age, "age_group", ["18-30 years"])

off = india(load("offences"))
hb = off[(off.offence_group == "Human body") & (off.row_type == "group total")].groupby("year")["count"].sum()
gt = off[off.row_type == "grand total"].groupby("year")["count"].sum()
body = [[int(y), round(hb[y] / gt[y] * 100, 1)] for y in gt.index if y in hb.index and gt[y] > 0]

# States: undertrials per 100,000 people, every year. Population from population.py:
# each year's own population if data/source/population.xlsx exists, else Census 2011 cut to each boundary period
sts = pd.read_excel(C / "states.xlsx")
sts["to_year"] = sts.to_year.fillna(9999)
sts = sts[sts.state_type != "Total"]
# all undertrials (Table 6.4 basis, includes foreign nationals), same total as the trend line
cd = load("confinement_duration")
sp = cd[(cd.duration == "Total") & (cd.gender == "Total") & cd.state_type.isin(["State", "UT"]) & (cd.year >= 1998)]
LONG = ["1 to 2 Years", "2 to 3 Years", "3 to 5 Years", "Above 5 Years"]
cdt = cd[(cd.gender == "Total") & cd.state_type.isin(["State", "UT"])]
over_state = cdt[cdt.duration.isin(LONG)].groupby(["year", "state"])["count"].sum(min_count=1)
def over_pct(r):
    v = over_state.get((r.year, r.state))
    return None if v is None or pd.isna(v) or not r["count"] else round(float(v) / float(r["count"]) * 100, 1)


POP = population.load()
states = {}
for _, r in sp.iterrows():
    pp = POP["pop"](r.state, int(r.year))
    if not pp or pd.isna(r["count"]):
        continue
    states.setdefault(int(r.year), []).append([r.state, int(r["count"]), round(float(r["count"]) / pp * 1e5, 1), over_pct(r)])
# India rate: the All India total over India's population, so a state missing from a year does not lower it
india_pl = {}
for y, rows in states.items():
    ip = POP["pop"]("All India", y)
    # NCRB's headline total where there is one (the number the page shows), else the table total
    hl0 = pd.read_excel(ROOT / "data" / "source" / "headline.xlsx").dropna(subset=["Year"])
    n = dict(zip(hl0.Year.astype(int), hl0.Undertrials)).get(y, tot[y])
    india_pl[y] = round(float(n) / ip * 1e5, 1) if ip else None
    rows.sort(key=lambda x: -x[2])
LAST = max(states)
rate = dict(by_year=POP["by_year"], label=POP["label"], source=POP["source"],
            years=sorted(states) if POP["by_year"] else [LAST])

# Time in jail: four grouped bands, share of all undertrials, for selected years
BANDS = [("Under 3 months", ["Up to 3 Months"]), ("3 to 12 months", ["3 to 6 Months", "6 to 12 Months"]),
         ("1 to 3 years", ["1 to 2 Years", "2 to 3 Years"]), ("Over 3 years", ["3 to 5 Years", "Above 5 Years"])]
bands = {}
for y in tot.index:
    g = dur[dur.year == y].set_index("duration")["count"]
    bands[int(y)] = [round(float(g[ks].sum()) / float(tot[y]) * 100, 1) for _, ks in BANDS]

# Why held: biggest offences in the latest year, share of undertrials held under IPC (BNS and IPC from 2024)
offs = off[off.row_type == "offence"]
top = offs[(offs.year == offs.year.max()) & (offs.offence != "Other IPC/BNS crimes")].nlargest(6, "count").offence.tolist()
# 2001 onward: the 1997-2000 totals in the source sheets are partly illegible
offences = {}
for name in top:
    offences[name] = [[int(y), round(float(offs[(offs.year == y) & (offs.offence == name)]["count"].sum()) / float(gt[y]) * 100, 1)]
                      for y in sorted(gt.index) if y >= 2001]


# Undertrials as % of all prisoners, by state and year (Indian nationals, NCRB Table 3.1)
us = pop[(pop.inmate_type == "Undertrials") & (pop.gender == "Total") & pop.state_type.isin(["State", "UT"]) & pop.share_pct.notna()]
ut_share_states = {}
for _, r in us.iterrows():
    ut_share_states.setdefault(int(r.year), {})[r.state] = round(float(r.share_pct), 1)


# Who: every category of each profile, % of undertrials where the detail was reported, every year published
edu_df, rel_df = load("education"), load("religion")
WHO = {
    "Education": (edu_df, "education", [("Illiterate", ["Illiterate"]), ("Below Class 10", ["Below Class X"]),
                  ("Class 10 to below graduation", ["Class X & above but below Graduation"]),
                  ("Graduate and above", ["Graduate", "Holding Tech. Degree/Diploma", "Post Graduate"])]),
    "Age": (age, "age_group", [("16 to 18", ["16-18 years"]), ("18 to 30", ["18-30 years"]), ("30 to 50", ["30-50 years"]), ("Over 50", ["50+ years"])]),
    "Religion": (rel_df, "religion", [(c, [c]) for c in ["Hindu", "Muslim", "Sikh", "Christian", "Others"]]),
    "Caste": (caste, "caste", [(c, [c]) for c in ["SC", "ST", "OBC", "Others"]]),
}
who = {}
for dim, (df, col, groups) in WHO.items():
    who[dim] = {lab: [p for p in share(df, col, ks) if p[1] is not None] for lab, ks in groups}
# Like-for-like: each state's caste and religion counts per year, so a change between two years can use only the states that reported in both
def by_state(df, col, groups):
    """{"cats": [group names], "years": {year: {state: [count per group]}}} for states that reported the breakdown"""
    which = {k: i for i, (_, ks) in enumerate(groups) for k in ks}
    d = df[df.state_type.isin(["State", "UT"]) & df[col].isin(which) & df["count"].notna()]
    out = {}
    for r in d.itertuples():
        out.setdefault(str(int(r.year)), {}).setdefault(r.state, [0] * len(groups))[which[getattr(r, col)]] += int(r.count)
    return {"cats": [g for g, _ in groups], "years": out}


who_states = {dim: by_state(df, col, groups) for dim, (df, col, groups) in WHO.items()}
who["Gender"] = {"Women": [[int(y), round(ut.loc[y, "Female"] / ut.loc[y, "Total"] * 100, 1)] for y in ut.index]}


def tidy(v):
    return sorted([[int(y), None if x is None else float(x)] for y, x in v])


trend, over1, ut_share, women, edu, sc, st, muslim, young, body = map(tidy, [trend, over1, ut_share, women, edu, sc, st, muslim, young, body])
trend = [[y, int(x)] for y, x in trend]
# NCRB's headline totals (data/source/headline.xlsx), used where they differ from the sum of the breakdown tables
hl = pd.read_excel(ROOT / "data" / "source" / "headline.xlsx").dropna(subset=["Year"])
HEADLINE = {int(r.Year): dict(undertrials=int(r.Undertrials), prisoners=int(r.Prisoners)) for r in hl.itertuples()}
for y, h in HEADLINE.items():
    trend = [[yy, h["undertrials"] if yy == y else v] for yy, v in trend]
    ut_share = [[yy, round(h["undertrials"] / h["prisoners"] * 100, 1) if yy == y else v] for yy, v in ut_share]
# Places: India and every state/UT, for the homepage's chosen place.
# t: [year, undertrials, % of prisoners, women % of undertrials]   h: [year, % held over 1, 3 and 5 years]
# off: the six most common IPC/BNS charges in the latest year, % of that place's IPC/BNS undertrials
def r1(v):
    return None if v is None or pd.isna(v) else round(float(v), 1)


def held_rows(g):
    """g: confinement rows of one place (gender Total) -> [[year, over1, over3, over5]]"""
    out = []
    for y, d in g.groupby("year"):
        d = d.set_index("duration")["count"]
        t = d.get("Total")
        if t is None or pd.isna(t) or not t:
            continue
        s = lambda ks: r1(d.reindex(ks).sum(min_count=1) / t * 100) if d.reindex(ks).notna().any() else None
        out.append([int(y), s(LONG), s(["3 to 5 Years", "Above 5 Years"]), s(["Above 5 Years"])])
    return out


def top_off(g):
    """g: offence rows of one place in one year -> [[charge, %]] for the six largest"""
    gtot = g[g.row_type == "grand total"]["count"].sum(min_count=1)
    o = g[(g.row_type == "offence") & (g.offence != "Other IPC/BNS crimes") & g["count"].notna()]
    if pd.isna(gtot) or not gtot or o.empty:
        return []
    return [[r.offence, r1(r.count / gtot * 100)] for r in o.nlargest(6, "count").itertuples()]


OFF_Y = int(off.year.max())
pops = pop[pop.inmate_type == "Undertrials"]
places = {"India": dict(
    t=[[y, v, dict(ut_share).get(y), dict(women).get(y)] for y, v in trend],
    h=held_rows(dur), off=top_off(india(load("offences"))[lambda d: d.year == OFF_Y]))}
allo = load("offences")
for name in sorted(cdt.state.unique()):
    c = cdt[(cdt.state == name)]
    pu = pops[pops.state == name].pivot_table(index="year", columns="gender", values="count")
    psh = pops[(pops.state == name) & (pops.gender == "Total")].set_index("year")["share_pct"]
    t = []
    for y, n in c[c.duration == "Total"].set_index("year")["count"].sort_index().items():
        if pd.isna(n):
            continue
        w = r1(pu.loc[y, "Female"] / pu.loc[y, "Total"] * 100) if y in pu.index and "Female" in pu and pu.loc[y, "Total"] else None
        t.append([int(y), int(n), r1(psh.get(y)), w])
    og = allo[(allo.state == name) & (allo.year == OFF_Y)]
    places[name] = dict(t=t, h=held_rows(c), off=top_off(og),
                        noipc=bool(og[og.row_type == "grand total"]["count"].sum(min_count=1) == 0))
bns = sorted(set(allo[allo.note.astype(str).str.contains("new BNS", na=False)].offence))
over_n = int(over[tot.index.max()]); over3_n = int(dur[(dur.year == tot.index.max()) & dur.duration.isin(['3 to 5 Years', 'Above 5 Years'])]['count'].sum())
data = dict(headline={str(y): h for y, h in HEADLINE.items()}, over_n=over_n, over3_n=over3_n, trend=trend, over1=over1, ut_share=ut_share, women=women, edu=edu, sc=sc, st=st,
            muslim=muslim, young=young, body=body, states=states, india_pl=india_pl,
            band_names=[b[0] for b in BANDS], bands=bands, offences=offences, ut_share_states=ut_share_states, who=who, who_states=who_states,
            coverage={k: {str(y): c for y, c in v.items()} for k, v in coverage().items()},
            rules=RULES, rate=rate, bench=benchmarks.load(), places=places, off_year=OFF_Y, bns=bns)
(ROOT / "site" / "assets" / "data.js").write_text("window.HOME=" + isig(json.dumps(data, separators=(",", ":"), ensure_ascii=False)) + ";\n", encoding="utf-8")
for k, v in data.items():
    if isinstance(v, list) and v and len(v[0]) == 2 and not isinstance(v[0], str):
        print(k, v[0], v[-1], len(v), "gaps:", [y for y, x in v if x is None])
print("bands years", min(bands), max(bands), len(bands))
print("offences", {k: (v[0], v[-1], len(v)) for k, v in offences.items()})
print("states years", min(states), max(states), "india_pl", india_pl[max(states)])
