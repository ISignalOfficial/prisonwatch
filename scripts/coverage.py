"""Coverage of a breakdown: undertrials in states that reported it, as a share of all undertrials, all-India.

A state counts as reporting a breakdown in a year when at least one of its categories has a figure.
A state's undertrials come from the sheet's own Total row, or from confinement_duration when that row is empty.
"""
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
C = ROOT / "data" / "clean"

# breakdown -> (clean file, category column, gender column or None)
BREAKDOWNS = {
    "caste": ("caste", "caste", None),
    "religion": ("religion", "religion", None),
    "education": ("education", "education", None),
    "age": ("age", "age_group", "gender"),
    "confinement": ("confinement_duration", "duration", "gender"),
    "offences": ("offences", "offence", None),
}


def _states(df, gcol):
    df = df[df.state_type.isin(["State", "UT"])]
    return df[df[gcol] == "Total"] if gcol else df


def _all_undertrials():
    cd = _states(pd.read_excel(C / "confinement_duration.xlsx", sheet_name="data"), "gender")
    cd = cd[cd.duration == "Total"]
    return {(int(r.year), r.state): r.count for r in cd.itertuples() if pd.notna(r.count)}


def coverage():
    """{breakdown: {year: [percent covered, [states with undertrials that gave no breakdown]]}}"""
    base = _all_undertrials()
    out = {}
    for name, (file, col, gcol) in BREAKDOWNS.items():
        df = _states(pd.read_excel(C / f"{file}.xlsx", sheet_name="data"), gcol)
        if file == "offences":
            parts = df[df.row_type == "offence"]
            tots = df[df.row_type == "grand total"]
        else:
            parts = df[(df[col] != "Total") & ~df[col].astype(str).str.contains("Share", case=False)]
            tots = df[df[col] == "Total"]
        told = set(zip(parts[parts["count"].notna()].year.astype(int), parts[parts["count"].notna()].state))
        tot = {(int(r.year), r.state): r.count for r in tots.itertuples() if pd.notna(r.count)}
        res = {}
        for y in sorted(int(v) for v in df.year.unique()):
            places = {s for s in df[df.year == y].state.unique()}
            held = {s: tot.get((y, s), base.get((y, s))) for s in places}
            held = {s: float(v) for s, v in held.items() if v is not None and pd.notna(v) and v > 0}
            all_n = sum(held.values())
            if not all_n:
                continue
            have = sum(v for s, v in held.items() if (y, s) in told)
            if not have:   # nothing published for the year at all (2016 caste and religion)
                continue
            res[y] = [round(have / all_n * 100, 1), sorted(s for s in held if (y, s) not in told)]
        out[name] = res
    return out


if __name__ == "__main__":
    for k, v in coverage().items():
        low = {y: c for y, c in v.items() if c[0] < 95}
        print(k, len(v), "years; below 95%:", {y: (c[0], c[1]) for y, c in low.items()})
