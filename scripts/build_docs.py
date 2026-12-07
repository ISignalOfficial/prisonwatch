"""Builds site/assets/docs.js for the Methods and Data pages, from the clean files and data/update_log.json.

Everything on those two pages that is a fact about the data comes from here: coverage by year and breakdown,
years with no figures, boundary changes, the years each gender is given, corrections to NCRB's tables,
file details for the downloads, and the update log. Run after build_measures.py (update.py does this).
"""
import csv
import datetime
import hashlib
import json
import re
from pathlib import Path

import pandas as pd

import benchmarks
import population
from rules import RULES

ROOT = Path(__file__).resolve().parents[1]
CLEAN = ROOT / "data" / "clean"
LOG = ROOT / "data" / "update_log.json"
TODAY = datetime.date.today().isoformat()

# the files, in the order the Data page lists them: title, what one row is, and its main column of categories
FILES = [
    ("inmate_population", "Inmate Population", "Prisoners on 31 December by type (undertrials, convicts, detenues, others) and gender, for India, the totals and every state and UT.", "inmate_type"),
    ("confinement_duration", "Confinement Duration", "Undertrials by how long they had been held so far, from up to three months to over five years, and by gender.", "duration"),
    ("caste", "Caste", "Undertrials by caste group: SC, ST, OBC and others.", "caste"),
    ("religion", "Religion", "Undertrials by religion: Hindu, Muslim, Sikh, Christian and others.", "religion"),
    ("education", "Education", "Undertrials by schooling, from illiterate to postgraduate, in NCRB's own category names.", "education"),
    ("age", "Age", "Undertrials by age group, and by gender for the years NCRB gave it.", "age_group"),
    ("offences", "IPC Offences", "Undertrials by charge under the IPC (and the BNS from 2024), with group and grand totals.", "offence"),
    ("states", "States and population", "Every state and UT by boundary period, with its Census 2011 population, for matching rows and computing rates.", None),
]
BREAKDOWNS = [("caste", "Caste"), ("religion", "Religion"), ("education", "Education"), ("age", "Age"), ("confinement_duration", "Time held"), ("offences", "Offences")]
# notes-sheet lines that every file repeats; the Data page shows only each file's own notes
GENERIC = ("Source: NCRB", "count = number", "share_pct = count as % of the sum", "state_type:", "Jammu & Kashmir is a State", "coverage_pct = ")
# note-column values that record a change to NCRB's figures, or a figure left as published but flagged
FIXED = re.compile(r"corrected|recovered|recomputed|read as 0|illegible", re.I)
FLAGGED = re.compile(r"does not add up", re.I)


def and_(s):
    return str(s).replace(" & ", " and ")


def years_text(ys):
    """[1998, 1999, 2000, 2004] -> '1998 to 2000, 2004'"""
    ys, out, i = sorted(set(int(y) for y in ys)), [], 0
    while i < len(ys):
        j = i
        while j + 1 < len(ys) and ys[j + 1] == ys[j] + 1:
            j += 1
        out.append(str(ys[i]) if i == j else f"{ys[i]} to {ys[j]}")
        i = j + 1
    return ", ".join(out)


def sheets(name):
    return pd.read_excel(CLEAN / f"{name}.xlsx", sheet_name=None)


log = json.loads(LOG.read_text(encoding="utf-8")) if LOG.exists() else {"entries": [], "files": {}}
files, coverage, gaps, genders, fixes = [], {}, [], {}, []
for name, title, desc, ccol in FILES:
    sh = sheets(name)
    data = sh.get("data", sh.get("states"))
    notes = [str(v) for v in sh["notes"].iloc[:, 0].dropna()] if "notes" in sh else []
    # last updated: the day the file's figures last changed (a hash of the data sheet, kept in the update log)
    h = hashlib.md5(data.to_csv(index=False).encode("utf-8")).hexdigest()
    f = log["files"].get(name)
    if not f or f["hash"] != h:
        f = log["files"][name] = {"hash": h, "updated": TODAY}
    yr = [int(data.year.min()), int(data.year.max())] if "year" in data else [int(data.from_year.min()), None]
    files.append(dict(file=f"{name}.xlsx", title=title, desc=desc, years=yr, rows=len(data), columns=list(data.columns),
                      updated=f["updated"], coverage="coverage_pct" in data, notes=[and_(n) for n in notes if not n.startswith(GENERIC)]))
    if "year" not in data:
        continue
    india = data[data.state == "All India"]
    # years NCRB published nothing for this sheet (2016 for caste and religion)
    none = sorted(int(y) for y, g in india.groupby("year") if g["count"].isna().all())
    if none:
        gaps.append(dict(title=title, years=none))
    if "coverage_pct" in data and name in dict(BREAKDOWNS):
        cv = india.groupby("year")[["coverage_pct", "missing_states"]].first()
        coverage[name] = {int(y): [None if pd.isna(r.coverage_pct) else float(r.coverage_pct),
                                   [] if pd.isna(r.missing_states) else [and_(s) for s in str(r.missing_states).split("; ")]] for y, r in cv.iterrows()}
    if "gender" in data:
        genders[title] = {g: years_text(sorted(set(int(y) for y in data[(data.gender == g) & data["count"].notna()].year)))
                          for g in data.gender.unique() if g != "Total"}
    # corrections, from the note column: what was changed, in which years and states
    nt = data[data.note.notna()].copy()
    # NCRB cells printed illegibly were left blank: one line, whatever the garbled text was
    nt["note"] = nt.note.str.replace(r"^illegible in source.*", "illegible in source, left blank", regex=True)
    for note, g in nt.groupby("note"):
        kind = "blank" if note.startswith("illegible") else "fixed" if FIXED.search(note) else "flagged" if FLAGGED.search(note) else None
        if kind:
            fixes.append(dict(title=title, kind=kind, note=and_(note), rows=len(g), years=years_text(g.year),
                              states=sorted(and_(s) for s in g.state.unique())))
    for n in notes:
        # a correction the notes sheet describes that the note column does not already show
        if re.search(r"shifted|replaced", n, re.I) and not any(f["title"] == title and "shifted" in f["note"] for f in fixes):
            fixes.append(dict(title=title, kind="fixed", note=and_(n), rows=None, years="", states=[]))

# boundary changes, from states.xlsx: states with more than one period, and states formed after 1997
st = sheets("states")["states"]
st = st[st.state_type != "Total"]
multi = st.groupby("state").filter(lambda g: len(g) > 1 or g.from_year.min() > 1997 or g.to_year.notna().any())
bounds = [dict(state=and_(r.state), from_year=int(r.from_year), to_year=None if pd.isna(r.to_year) else int(r.to_year), note=and_(r.boundary_note))
          for r in multi.sort_values(["state", "from_year"]).itertuples()]

# rates, the small-place rule and the benchmark shares
M = json.loads((ROOT / "site" / "assets" / "measures.js").read_text(encoding="utf-8").split("=", 1)[1].rstrip().rstrip(";"))
latest = str(M["latest"])
small = sorted(p for p, v in M["v"]["ut"][latest].items() if v is not None and M["kind"][p] == "state" and v < RULES["small_min"])
POP = population.load()
B = benchmarks.load()
bench = [dict(group=g, share=v, breakdown=dim) for dim, d in B["india"].items() for g, v in d.items()]

# the combined measures file built by build_measures.py
mfile = f"prisonwatch_state_measures_{latest}.csv"
mrows = sum(1 for _ in open(ROOT / "site" / "data" / mfile, encoding="utf-8-sig")) - 1
files.append(dict(file=mfile, title=f"All measures by state, {latest}", years=[int(latest), int(latest)], rows=mrows,
                  desc="One row per place: every measure on the Places page for the latest year, with its rank among states and the reason for any blank.",
                  columns=next(csv.reader(open(ROOT / "site" / "data" / mfile, encoding="utf-8-sig"))), updated=log["files"].get("measures", {}).get("updated", TODAY),
                  coverage=False, notes=[(f"Ranks are among states and UTs with at least {RULES['small_min']} undertrials; smaller places are marked small_not_ranked." if RULES["small_min"] > 0 else "Ranks are among all states and UTs, whatever their size."),
                                          "Breakdown shares count only undertrials whose detail was reported; the notes column says when a state gave none."]))
mh = hashlib.md5((ROOT / "site" / "data" / mfile).read_bytes()).hexdigest()
if log["files"].get("measures", {}).get("hash") != mh:
    log["files"]["measures"] = {"hash": mh, "updated": TODAY}
    files[-1]["updated"] = TODAY

LOG.write_text(json.dumps(log, indent=1, ensure_ascii=False), encoding="utf-8")
out = dict(latest=int(latest), rules=RULES, rate=dict(by_year=POP["by_year"], label=POP["label"], source=POP["source"]),
           small=small, bench=bench, bench_label=B["label"], bench_source=B["source"], files=files, coverage=coverage, breakdowns=BREAKDOWNS,
           gaps=gaps, genders=genders, bounds=bounds, fixes=fixes, log=log["entries"])
(ROOT / "site" / "assets" / "docs.js").write_text("window.DOCS=" + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
print("docs", len(files), "files,", len(fixes), "corrections,", len(log["entries"]), "log entries")
