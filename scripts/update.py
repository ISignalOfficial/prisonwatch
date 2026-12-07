"""Check the source sheets in data/source, then rebuild the site's data.

    python scripts/update.py                 check, and rebuild the site if nothing is wrong
    python scripts/update.py --check         check only
    python scripts/update.py --base origin/main

The sheets are compared with the version at --base (a git branch or commit, default HEAD), so the
report can say what is new or changed. Writes data/report.json and prints the report.
Exits with 1 when a problem stops the update.
"""
import argparse
import io
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pandas as pd

from names import HEADLINE, SHEETS, TOTALS, state, tidy

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "source"
SITE = ROOT / "site"
MISSING = {"", "-", "--", "---", "NA", "ΝΑ", "N.A.", "Not published by NCRB", "O"}
SHOW = 8   # examples listed per problem

errors, warnings, info = [], [], []


def err(sheet, msg):
    errors.append({"sheet": sheet, "text": msg})


def warn(sheet, msg):
    warnings.append({"sheet": sheet, "text": msg})


def rows_list(idx):
    """Excel row numbers (header is row 1) for a few index values."""
    rows = [str(i + 2) for i in list(idx)[:SHOW]]
    more = len(idx) - SHOW
    return ", ".join(rows) + (f" and {more} more" if more > 0 else "")


def read_base(ref, name):
    try:
        raw = subprocess.run(["git", "show", f"{ref}:data/source/{name}.xlsx"], cwd=ROOT, capture_output=True, check=True).stdout
        return pd.read_excel(io.BytesIO(raw), dtype=str)
    except (subprocess.CalledProcessError, ValueError, FileNotFoundError):
        return None


def count(v):
    """A count cell as a number, None when it is a 'not available' marker, or the text when it is neither."""
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    s = str(v).strip()
    if s in MISSING:
        return None
    try:
        f = float(s.replace(",", ""))
        return f if f >= 0 and f == int(f) else s
    except ValueError:
        return s


def check_sheet(name, base_ref):
    cols, cats = SHEETS[name]
    path = SRC / f"{name}.xlsx"
    if not path.exists():
        err(name, f"The file {name}.xlsx is missing from data/source.")
        return None
    try:
        df = pd.read_excel(path, dtype=str)
    except Exception as e:  # noqa: BLE001 - any unreadable file is reported, not raised
        err(name, f"The file could not be opened as an Excel sheet ({e}).")
        return None
    miss = [c for c in cols if c not in df.columns]
    if miss:
        err(name, f"Missing column(s): {', '.join(miss)}. The first row must have these headings: {', '.join(cols)}.")
        return None
    df = df[cols].copy()
    df = df[df.notna().any(axis=1)]
    scol, ccol = cols[1], cols[-1]
    base = read_base(base_ref, name)
    yr = pd.to_numeric(df.Year, errors="coerce")
    bad = df.index[yr.isna() | (yr != yr.round())]
    if base is not None and len(bad):   # rows without a year that were already there are skipped by the cleaning step
        seen = set(map(tuple, base.reindex(columns=cols).astype(str).values))
        bad = [i for i in bad if tuple(df.loc[i].astype(str)) not in seen]
    if len(bad):
        err(name, f"Year is not a year in rows {rows_list(bad)}.")
    df = df[yr.notna() & (yr == yr.round())].copy()
    df["year"] = yr[yr.notna()].astype(int)
    df["state"] = df[scol].map(state)
    for c in cats:
        df[c] = df[c].map(tidy)
    if name == "age":   # rows of percentages; the cleaning step works them out again
        df = df[df.Category != "Share"]

    if base is not None and all(c in base.columns for c in cols):
        base = base[cols].copy()
        by = pd.to_numeric(base.Year, errors="coerce")
        base = base[by.notna()].copy()
        base["year"] = by[by.notna()].astype(int)
        base["state"] = base[scol].map(state)
        for c in cats:
            base[c] = base[c].map(tidy)
        if name == "age":
            base = base[base.Category != "Share"]
        old_years = set(base.year)
    else:
        base, old_years = None, set()
        warn(name, "There is no published version to compare with, so only the basic checks were run.")

    new = df[~df.year.isin(old_years)]
    new_years = sorted(set(new.year))

    # names must be ones the published sheet already uses (new offence names are allowed, with a note)
    if base is not None:
        known_states = set(base.state)
        u = new.index[~new.state.isin(known_states)]
        if len(u):
            names = sorted(set(new.loc[u, "state"]))
            err(name, f"Unknown state or UT name(s): {', '.join(names)} (rows {rows_list(u)}). "
                      "Use the spelling in the rows for earlier years.")
        for c in cats:
            known = set(base[c])
            u = new.index[~new[c].isin(known)]
            if not len(u):
                continue
            vals = sorted(set(new.loc[u, c]))
            if name == "offences" and c == "Offence":
                warn(name, f"New offence name(s) not used in earlier years: {', '.join(vals[:SHOW])}"
                           f"{' and more' if len(vals) > SHOW else ''}. Check the spelling; new BNS heads are fine.")
            else:
                err(name, f"Unknown {c} value(s): {', '.join(vals)} (rows {rows_list(u)}). "
                          f"Use one of: {', '.join(sorted(known))}.")

    # counts in the new years: a whole number, or a 'not available' marker
    vals = new[ccol].map(count)
    bad = new.index[vals.map(lambda v: isinstance(v, str))]
    if len(bad):
        err(name, f"{ccol} is not a whole number in rows {rows_list(bad)} "
                  f"(e.g. '{new.loc[bad[0], ccol]}'). Leave the cell blank or write '-' when there is no figure.")
    keys = ["year", "state"] + cats
    dup = new.index[new.duplicated(keys, keep=False)]
    if len(dup):
        err(name, f"The same state, year and category appear more than once (rows {rows_list(dup)}).")

    if base is not None:
        # earlier years should not change without a reason
        a = base.assign(v=base[ccol].map(count).map(lambda v: v if not isinstance(v, str) else None))
        b = df[df.year.isin(old_years)]
        b = b.assign(v=b[ccol].map(count).map(lambda v: v if not isinstance(v, str) else None))
        m = a.drop_duplicates(keys).merge(b.drop_duplicates(keys), on=keys, how="outer", suffixes=("_old", "_new"), indicator=True)
        gone = m[m._merge == "left_only"]
        changed = m[(m._merge == "both") & (m.v_old.fillna(-1) != m.v_new.fillna(-1))]
        if len(gone):
            warn(name, f"{len(gone)} row(s) from earlier years were removed, e.g. {gone.year.iloc[0]} {gone.state.iloc[0]}.")
        if len(changed):
            ex = "; ".join(f"{r.year} {r.state} {' '.join(str(getattr(r, c)) for c in cats)}: {fmt(r.v_old)} to {fmt(r.v_new)}"
                           for r in changed.head(3).itertuples())
            warn(name, f"{len(changed)} figure(s) for earlier years changed, e.g. {ex}.")

    for y in new_years:
        cur = df[df.year == y]
        # places that reported last year but are missing now
        prev = df[df.year == y - 1]
        if len(prev):
            lost = sorted(set(prev.state) - set(cur.state) - TOTALS)
            if lost:
                warn(name, f"{y}: no rows for {', '.join(lost)}, which had rows in {y - 1}.")
        # the All India row should equal the sum of states and UTs
        tot = cur.assign(v=cur[ccol].map(count).map(lambda v: v if not isinstance(v, str) else None))
        off = []
        for k, g in tot.groupby(cats):
            india = g[g.state == "All India"].v.dropna()
            parts = g[~g.state.isin(TOTALS)].v.dropna()
            if len(india) == 1 and len(parts) and abs(parts.sum() - india.iloc[0]) > max(2, 0.01 * india.iloc[0]):
                off.append(f"{' / '.join(k if isinstance(k, tuple) else (k,))}: states add up to {fmt(parts.sum())}, All India is {fmt(india.iloc[0])}")
        if off:
            warn(name, f"{y}: All India does not match the sum of states for {len(off)} row(s), e.g. {off[0]}.")
        if not (cur.state == "All India").any():
            err(name, f"{y}: there is no 'Total (All India)' row.")
    info.append({"sheet": name, "text": f"{df.year.min()} to {df.year.max()}"
                 + (f", new: {', '.join(map(str, new_years))} ({len(new)} rows)" if new_years else ", no new year")})
    return df, new_years, tot_india(df, cats, ccol)


def tot_india(df, cats, ccol):
    """All India total by year (Total rows of every category column, or their sum)."""
    g = df[df.state == "All India"].copy()
    g["v"] = g[ccol].map(count).map(lambda v: v if not isinstance(v, str) else None)
    for c in cats:
        if (g[c] == "Total").any():
            g = g[g[c] == "Total"]
    return g.groupby("year").v.sum(min_count=1).dropna().to_dict()


def fmt(v):
    return "blank" if v is None or pd.isna(v) else f"{int(v):,}"


def check_headline(latest):
    path = SRC / "headline.xlsx"
    if not path.exists():
        err("headline", "The file headline.xlsx is missing from data/source.")
        return
    h = pd.read_excel(path, dtype=str)
    miss = [c for c in HEADLINE if c not in h.columns]
    if miss:
        err("headline", f"Missing column(s): {', '.join(miss)}. The first row must be: {', '.join(HEADLINE)}.")
        return
    h = h[h.notna().any(axis=1)]
    for c in HEADLINE:
        bad = h.index[h[c].map(lambda v: not re.fullmatch(r"\d+", str(v).replace(",", "").strip()))]
        if len(bad):
            err("headline", f"{c} is not a whole number in rows {rows_list(bad)}.")
    years = set(pd.to_numeric(h.Year, errors="coerce").dropna().astype(int))
    if latest and latest not in years:
        warn("headline", f"No headline totals for {latest}. The site will use the sum of the tables for {latest}; "
                         "add NCRB's headline figures (undertrials and all prisoners) if they are published.")


def number_col(sheet, df, c, lo=None, hi=None):
    v = pd.to_numeric(df[c].astype(str).str.replace(",", "").str.strip(), errors="coerce")
    bad = df.index[v.isna() | ((v < lo) if lo is not None else False) | ((v > hi) if hi is not None else False)]
    if len(bad):
        err(sheet, f"{c} is not a valid number in rows {rows_list(bad)}.")
    return v


def check_optional():
    """Optional sheets: population.xlsx (rates), benchmarks.xlsx and census2011_groups.xlsx (population shares)."""
    sts = pd.read_excel(ROOT / "data" / "clean" / "states.xlsx")
    known = set(sts.state) | {"India"}
    p = SRC / "population.xlsx"
    if not p.exists():
        info.append({"sheet": "population", "text": "No population.xlsx: rates per 100,000 people use Census 2011 and are shown for the latest year only."})
    else:
        d = pd.read_excel(p)
        d.columns = [str(c).strip().lower() for c in d.columns]
        miss = [c for c in ["year", "state", "population", "source"] if c not in d.columns]
        if miss:
            err("population", f"Missing column(s): {', '.join(miss)}. The first row must be: year, state, population, source.")
        else:
            d = d[d.notna().any(axis=1)]
            number_col("population", d, "year", 1990, 2100)
            number_col("population", d, "population", 1)
            names = d.state.map(state)
            u = d.index[~names.isin(known)]
            if len(u):
                err("population", f"Unknown state or UT name(s): {', '.join(sorted(set(d.state[u].astype(str))))[:300]} (rows {rows_list(u)}).")
            dup = d.index[pd.DataFrame({"y": d.year, "s": names}).duplicated(keep=False)]
            if len(dup):
                err("population", f"The same state and year appear twice (rows {rows_list(dup)}).")
            # every state-year with undertrials needs a population
            cd = pd.read_excel(ROOT / "data" / "clean" / "confinement_duration.xlsx", sheet_name="data")
            need = set(map(tuple, cd[cd.state_type.isin(["State", "UT"])][["year", "state"]].drop_duplicates().astype({"year": int}).values.tolist()))
            have = set(zip(pd.to_numeric(d.year, errors="coerce").fillna(0).astype(int), names))
            gap = sorted(need - have)
            if gap:
                warn("population", f"No population for {len(gap)} state-years, e.g. {', '.join(f'{s} {y}' for y, s in gap[:SHOW])}. "
                                   "Those places will have no rate in those years.")
    b = SRC / "benchmarks.xlsx"
    if b.exists():
        d = pd.read_excel(b)
        miss = [c for c in ["breakdown", "group", "share_pct", "source"] if c not in d.columns]
        if miss:
            err("benchmarks", f"Missing column(s): {', '.join(miss)}.")
        else:
            number_col("benchmarks", d, "share_pct", 0, 100)
    g = SRC / "census2011_groups.xlsx"
    if g.exists():
        d = pd.read_excel(g)
        d.columns = [str(c).strip().lower() for c in d.columns]
        miss = [c for c in ["state", "group", "share"] if c not in d.columns]
        if miss:
            err("census2011_groups", f"Missing column(s): {', '.join(miss)}.")
        else:
            number_col("census2011_groups", d, "share", 0, 100)
            u = d.index[~d.state.map(state).isin(known)]
            if len(u):
                err("census2011_groups", f"Unknown state or UT name(s) in rows {rows_list(u)}.")


def run(script):
    p = subprocess.run([sys.executable, str(ROOT / "scripts" / script)], cwd=ROOT / "scripts", capture_output=True, text=True)
    if p.returncode:
        err("build", f"{script} failed: {p.stderr.strip().splitlines()[-1] if p.stderr.strip() else 'no message'}")
    return p.returncode == 0


def latest_year_on_site():
    m = re.search(r'"trend":\[(.*?)\]\]', (SITE / "assets" / "data.js").read_text(encoding="utf-8"))
    return int(re.findall(r"\[(\d{4}),", m.group(1))[-1]) if m else None


def log_years(ok):
    """Adds a line to data/update_log.json (shown on the Methods page) when a sheet brings a new year."""
    import datetime
    added = {n: r[1] for n, r in ok.items() if r[1]}
    if not added:
        return
    f = ROOT / "data" / "update_log.json"
    log = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {"entries": [], "files": {}}
    names = {"inmate_population": "Inmate Population", "confinement_duration": "Confinement Duration", "offences": "IPC Offences"}
    text = "Added " + "; ".join(f"{names.get(n, n.replace('_', ' ').title())} {', '.join(map(str, ys))}" for n, ys in added.items()) + "."
    log["entries"].append({"date": datetime.date.today().isoformat(), "commit": (os.environ.get("GITHUB_SHA") or "")[:7] or None, "text": text})
    f.write_text(json.dumps(log, indent=1, ensure_ascii=False), encoding="utf-8")


def build(old_last):
    for s in ["clean_data.py", "build_home_data.py", "build_explore_data.py", "build_measures.py", "build_docs.py"]:
        if not run(s):
            return False
    for f in (ROOT / "data" / "clean").glob("*.xlsx"):
        shutil.copy2(f, SITE / "data" / f.name)
    new_last = latest_year_on_site()
    for f in SITE.glob("*.html"):
        t = f.read_text(encoding="utf-8")
        # year ranges in the page text ("1998 to 2024"), and a new version so browsers fetch the new data
        if old_last and new_last and new_last != old_last:
            t = re.sub(rf"\b((?:19|20)\d\d to ){old_last}\b", rf"\g<1>{new_last}", t)
        t = re.sub(r"(assets/[\w/.-]+)\?v=(\d+)", lambda m: f"{m.group(1)}?v={int(m.group(2)) + 1}", t)
        f.write_text(t, encoding="utf-8", newline="\n")
    return True


def headline_numbers():
    t = (SITE / "assets" / "data.js").read_text(encoding="utf-8")
    H = json.loads(t[t.index("=") + 1:].rstrip().rstrip(";"))
    y, n = H["trend"][-1]
    p = H["trend"][-2] if len(H["trend"]) > 1 else None
    out = {"year": y, "undertrials": n}
    if p:
        out.update(prev_year=p[0], prev_undertrials=p[1], change_pct=round((n - p[1]) / p[1] * 100, 1))
    if str(y) in H["headline"]:
        out["prisoners"] = H["headline"][str(y)]["prisoners"]
    out["share_of_prisoners"] = H["ut_share"][-1][1]
    out["held_over_a_year_pct"] = H["over1"][-1][1]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="check only, do not rebuild")
    ap.add_argument("--base", default="HEAD", help="git branch or commit holding the published sheets")
    a = ap.parse_args()

    results = {n: check_sheet(n, a.base) for n in SHEETS}
    ok = {n: r for n, r in results.items() if r}
    new_years = sorted({y for r in ok.values() for y in r[1]})
    lasts = {n: int(r[0].year.max()) for n, r in ok.items()}
    latest = max(lasts.values()) if lasts else None
    behind = [n for n, y in lasts.items() if y < latest]
    if new_years and behind:
        warn("all", f"These sheets stop before {latest}: {', '.join(behind)}. Their pages will end at their own last year.")
    # a jump of more than 30% in the India total is worth a second look
    for n, r in ok.items():
        t = r[2]
        for y in r[1]:
            if y in t and (y - 1) in t and t[y - 1]:
                ch = (t[y] - t[y - 1]) / t[y - 1] * 100
                if abs(ch) > 30:
                    warn(n, f"{y}: the All India total changed by {ch:+.0f}% from {y - 1} ({fmt(t[y - 1])} to {fmt(t[y])}). "
                            "Check that the figures are for the right year.")
    check_headline(latest)
    check_optional()

    old_last = latest_year_on_site()
    built = False
    if not errors and not a.check:
        log_years(ok)
        built = build(old_last)
    report = {"ok": not errors, "built": built, "source_commit": os.environ.get("GITHUB_SHA"), "new_years": new_years, "errors": errors, "warnings": warnings, "sheets": info}
    if built:
        report["headline"] = headline_numbers()
    (ROOT / "data" / "report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")

    lines = ["Data check: " + ("passed" if report["ok"] else "stopped, fix the problems below")]
    for title, items in [("Problems", errors), ("Look at these", warnings), ("Sheets", info)]:
        if items:
            lines += ["", title + ":"] + [f"- {i['sheet']}: {i['text']}" for i in items]
    if built:
        h = report["headline"]
        lines += ["", f"Site rebuilt. {h['year']}: {h['undertrials']:,} undertrials"
                  + (f" ({h['change_pct']:+.1f}% from {h['prev_year']})" if "change_pct" in h else "") + "."]
    text = "\n".join(lines)
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text.replace("\n- ", "\n* ") + "\n")
    sys.exit(0 if report["ok"] else 1)


if __name__ == "__main__":
    main()
