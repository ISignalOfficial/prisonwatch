"""Build site/assets/measures.js: one list of measures for Places, Compare and Rankings.

Every measure has a value for India, the All States and All UTs totals and every state/UT, for every year it exists.
A value is None when the place gave no figure that year; the pages say "Not reported by [state] in [year]".
"""
import json
from pathlib import Path
import pandas as pd
from coverage import coverage
from rules import RULES
import population
import benchmarks

ROOT = Path(__file__).resolve().parents[1]
C = ROOT / "data" / "clean"
SRC = "NCRB, Prison Statistics India"


def load(name):
    return pd.read_excel(C / f"{name}.xlsx", sheet_name="data")


def r1(v):
    return None if v is None or pd.isna(v) else round(float(v), 1)


def place_name(s):
    return "India" if s == "All India" else s


V = {}      # id -> {year: {place: value}}
KIND = {}   # place -> india | total | state


def put(mid, y, s, v):
    s = place_name(s)
    V.setdefault(mid, {}).setdefault(int(y), {})[s] = v
    KIND.setdefault(s, "india" if s == "India" else "total" if s in ("All States", "All UTs") else "state")


# ---------- How many ----------
cd = load("confinement_duration")
cdt = cd[cd.gender == "Total"]
tot = cdt[cdt.duration == "Total"].set_index(["year", "state"])["count"]
hl = pd.read_excel(ROOT / "data" / "source" / "headline.xlsx").dropna(subset=["Year"])
HEAD = {int(r.Year): (int(r.Undertrials), int(r.Prisoners)) for r in hl.itertuples()}
for (y, s), n in tot.items():
    if pd.isna(n):
        continue
    if s == "All India" and int(y) in HEAD:
        n = HEAD[int(y)][0]
    put("ut", y, s, int(n))

pop = load("inmate_population")
pu = pop[pop.inmate_type == "Undertrials"]
for r in pu[pu.gender == "Total"].itertuples():
    v = r.share_pct
    if r.state == "All India" and int(r.year) in HEAD:
        v = HEAD[int(r.year)][0] / HEAD[int(r.year)][1] * 100
    if pd.notna(v) and v <= 100:
        put("ut_share", r.year, r.state, r1(v))
pv = pu.pivot_table(index=["year", "state"], columns="gender", values="count")
for (y, s), r in pv.iterrows():
    if pd.notna(r.get("Total")) and r["Total"] and pd.notna(r.get("Female")):
        put("women", y, s, r1(r["Female"] / r["Total"] * 100))

POP = population.load()
RATE_YEARS = sorted(V["ut"]) if POP["by_year"] else [max(V["ut"])]
for y in RATE_YEARS:
    for s, n in V["ut"][y].items():
        p = POP["pop"]("All India" if s == "India" else s, y)
        if p and KIND[s] != "total":
            put("ut_rate", y, s, r1(n / p * 1e5))

# ---------- How long ----------
LONG = {"over1": ["1 to 2 Years", "2 to 3 Years", "3 to 5 Years", "Above 5 Years"], "over3": ["3 to 5 Years", "Above 5 Years"], "over5": ["Above 5 Years"]}
for (y, s), g in cdt.groupby(["year", "state"]):
    g = g.set_index("duration")["count"]
    t = g.get("Total")
    if t is None or pd.isna(t) or not t:
        continue
    for mid, ks in LONG.items():
        part = g.reindex(ks)
        put(mid, y, s, r1(part.sum() / t * 100) if part.notna().any() else None)


# ---------- Who ----------
def shares(df, col, mid, cats, gcol=None):
    d = df[(df[col] != "Total") & ~df[col].astype(str).str.contains("Share", case=False)]
    if gcol:
        d = d[d[gcol] == "Total"]
    for (y, s), g in d.groupby(["year", "state"]):
        allc = g["count"].sum(min_count=1)
        part = g[g[col].isin(cats)]["count"].sum(min_count=1)
        put(mid, y, s, None if pd.isna(allc) or not allc or pd.isna(part) else r1(part / allc * 100))


caste, rel, edu, age = load("caste"), load("religion"), load("education"), load("age")
shares(caste, "caste", "sc", ["SC"])
shares(caste, "caste", "st", ["ST"])
shares(rel, "religion", "muslim", ["Muslim"])
shares(edu, "education", "below10", ["Illiterate", "Below Class X"])
shares(age, "age_group", "young", ["18-30 years"], "gender")

# ---------- Charges ----------
off = load("offences")
TOP, NOIPC = {}, {}
for (y, s), g in off.groupby(["year", "state"]):
    gt = g[g.row_type == "grand total"]["count"].sum(min_count=1)
    if gt == 0:   # NCRB lists no undertrials held under the IPC/BNS there (all under special and local laws)
        NOIPC.setdefault(str(int(y)), []).append(place_name(s))
    o = g[(g.row_type == "offence") & g["count"].notna()]
    if pd.isna(gt) or not gt or o.empty:
        put("murder", y, s, None)
        continue
    m = o[o.offence == "Murder"]["count"].sum(min_count=1)
    put("murder", y, s, None if pd.isna(m) else r1(m / gt * 100))
    t = o[o.offence != "Other IPC/BNS crimes"].nlargest(1, "count")
    if len(t) and t["count"].iloc[0] > 0:
        TOP.setdefault(int(y), {})[place_name(s)] = [t.offence.iloc[0].replace(" & ", " and "), r1(t["count"].iloc[0] / gt * 100)]
        put("topcharge", y, s, r1(t["count"].iloc[0] / gt * 100))
    else:
        put("topcharge", y, s, None)

# ---------- The list ----------
LATEST = max(V["ut"])
BENCH = benchmarks.load()
COV = coverage()
M = [
    dict(id="ut", group="many", label="Undertrials", unit="number", worse=True, cover=None,
         topic="population.html", view=dict(cat1="Undertrials"),
         defn="People held in judicial custody whose case a court has not yet decided, on 31 December."),
    dict(id="ut_share", group="many", label="Share of prisoners who are undertrials", unit="%", worse=True, cover=None,
         topic="population.html", view=dict(cat1="Undertrials", m1="share"),
         defn="Undertrials as a share of all prisoners (Indian nationals), on 31 December."),
    dict(id="ut_rate", group="many", label="Undertrials per 100,000 people", unit="per 100,000", worse=True, cover=None,
         topic="population.html", view=dict(cat1="Undertrials"),
         defn=f"Undertrials for every 100,000 people (population: {POP['source']}). Undertrials are counted where they are held, not where they live."),
    dict(id="over1", group="long", label="Held over 1 year", unit="%", worse=True, cover="confinement",
         topic="time.html", view=dict(m1="share"), defn="Share of undertrials who had spent more than one year in custody by 31 December."),
    dict(id="over3", group="long", label="Held over 3 years", unit="%", worse=True, cover="confinement",
         topic="time.html", view=dict(m1="share"), defn="Share of undertrials who had spent more than three years in custody by 31 December."),
    dict(id="over5", group="long", label="Held over 5 years", unit="%", worse=True, cover="confinement",
         topic="time.html", view=dict(cat1="Over 5 years", m1="share"), defn="Share of undertrials who had spent more than five years in custody by 31 December."),
    dict(id="women", group="who", label="Women", unit="%", worse=None, cover=None,
         topic="population.html", view=dict(cat1="Undertrials", g1="Female"), defn="Women as a share of undertrials (Indian nationals)."),
    dict(id="sc", group="who", label="Scheduled Castes (SC)", unit="%", worse=None, cover="caste", bench="SC", bdim="Caste",
         topic="caste.html", view=dict(cat1="SC", m1="share"), defn="SC undertrials as a share of undertrials whose caste was reported."),
    dict(id="st", group="who", label="Scheduled Tribes (ST)", unit="%", worse=None, cover="caste", bench="ST", bdim="Caste",
         topic="caste.html", view=dict(cat1="ST", m1="share"), defn="ST undertrials as a share of undertrials whose caste was reported."),
    dict(id="muslim", group="who", label="Muslim", unit="%", worse=None, cover="religion", bench="Muslim", bdim="Religion",
         topic="religion.html", view=dict(cat1="Muslim", m1="share"), defn="Muslim undertrials as a share of undertrials whose religion was reported."),
    dict(id="below10", group="who", label="Had not reached Class 10", unit="%", worse=None, cover="education",
         topic="education.html", view=dict(cat1="Below Class 10", m1="share"), defn="Illiterate undertrials and those educated below Class 10, as a share of undertrials whose education was reported."),
    dict(id="young", group="who", label="Aged 18 to 30", unit="%", worse=None, cover="age",
         topic="age.html", view=dict(cat1="18 to 30", m1="share"), defn="Undertrials aged 18 to 30 as a share of undertrials whose age was reported."),
    dict(id="murder", group="charges", label="Charged with murder", unit="%", worse=None, cover="offences",
         topic="offences.html", view=dict(cat1="Murder", m1="share"), defn="Undertrials charged with murder as a share of undertrials held under the IPC (and the BNS from 2024)."),
    dict(id="topcharge", group="charges", label="Most common charge", unit="%", worse=None, cover="offences",
         topic="offences.html", view=dict(), defn="The IPC/BNS charge held against the most undertrials, and its share of IPC/BNS undertrials."),
]
for m in M:
    ys = sorted(y for y, d in V[m["id"]].items() if any(v is not None for v in d.values()))
    m["years"] = ys
    m["year"] = ys[-1]
    m["source"] = f"{SRC} {ys[0]} to {ys[-1]}" + (f"; population: {POP['source']}" if m["id"] == "ut_rate" else "")
    if m.get("bench"):
        b = BENCH["india"].get(m.pop("bdim"), {}).get(m["bench"])
        m["bench"] = dict(India=b, label=BENCH["label"]) if b is not None else None
    m["cov"] = {str(y): c for y, c in COV.get(m["cover"], {}).items()} if m["cover"] else None

out = dict(latest=LATEST, rules=RULES, rate=dict(by_year=POP["by_year"], label=POP["label"], source=POP["source"], years=RATE_YEARS),
           groups=[["many", "How many"], ["long", "How long"], ["who", "Who"], ["charges", "Charges"]],
           main=dict(many="ut_share", long="over1", who="below10", charges="murder"),
           kind=KIND, measures=M,
           v={k: {str(y): d for y, d in sorted(v.items())} for k, v in V.items()},
           top={str(y): d for y, d in sorted(TOP.items())}, noipc=NOIPC)
(ROOT / "site" / "assets" / "measures.js").write_text(
    # ISignal style for names shown on the site: "and", not "&"
    "window.MEASURES=" + json.dumps(out, separators=(",", ":"), ensure_ascii=False).replace(" & ", " and ") + ";\n", encoding="utf-8")
print("measures", len(M), "places", len(KIND), "latest", LATEST,
      {m["id"]: (m["years"][0], m["year"]) for m in M})

# ---- one combined file for the Data page: every measure for every place, latest year, with ranks and the reason for any blank
import csv
from rules import SMALL_MIN
UNIT = {"number": "number", "%": "%", "per 100,000": "per 100,000 people"}
ORDER = sorted((p for p in KIND if V["ut"].get(LATEST, {}).get(p) is not None), key=lambda p: ({"india": 0, "total": 1}.get(KIND[p], 2), p))
small = lambda y, p: (V["ut"].get(y, {}).get(p) is not None and V["ut"][y][p] < SMALL_MIN)


def rank(mid, y, p):
    if KIND[p] != "state" or small(y, p):
        return ""
    vals = sorted(((v, s) for s, v in V[mid].get(y, {}).items() if v is not None and KIND[s] == "state" and not small(y, s)), reverse=True)
    for i, (v, s) in enumerate(vals):
        if s == p:
            return f"{i + 1} of {len(vals)}"
    return ""


def why(m, y, p):
    if m["id"] in ("murder", "topcharge") and p in NOIPC.get(str(y), []):
        return f"no undertrials held under the IPC or BNS in {y}"
    if m["id"] == "ut_rate" and KIND[p] == "total":
        return "no population figure for this total"
    return f"not reported in {y}"


head = ["place", "place_type"] + (["small_not_ranked"] if SMALL_MIN > 0 else [])
for m in M:
    unit = UNIT[m["unit"]] if m["id"] != "ut_rate" else f"per 100,000 people, population: {POP['source']}"
    head += [f"{m['label']}, {m['year']} ({unit})"] + ([] if m["id"] == "topcharge" else [f"{m['label']}: rank among states"])
    if m["id"] == "topcharge":
        head.insert(len(head) - 1, f"Most common charge, {m['year']}")
head += ["notes"]
rows = []
for p in ORDER:
    r = [p.replace(" & ", " and "), {"india": "India", "total": "Total"}.get(KIND[p], "State/UT"), ] + (["yes" if small(LATEST, p) else ""] if SMALL_MIN > 0 else [])
    blank = []
    for m in M:
        y = m["year"]
        v = V[m["id"]].get(y, {}).get(p)
        if m["id"] == "topcharge":
            t = TOP.get(y, {}).get(p)
            r += [t[0] if t else ""]
        r += ["" if v is None else v] + ([] if m["id"] == "topcharge" else [rank(m["id"], y, p) if v is not None else ""])
        if v is None:
            blank.append(f"{m['label']}: {why(m, y, p)}")
    r += ["; ".join(blank)]
    rows.append(r)
DATA = ROOT / "site" / "data"
for old in DATA.glob("prisonwatch_state_measures_*.csv"):
    old.unlink()
with open(DATA / f"prisonwatch_state_measures_{LATEST}.csv", "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f)
    w.writerow(head)
    w.writerows(rows)
print("measures csv", len(rows), "rows", len(head), "columns")
