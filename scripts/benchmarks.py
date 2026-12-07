"""Population benchmarks: each group's share of India's population (data/source/benchmarks.xlsx),
and, when data/source/census2011_groups.xlsx exists (state, group, share), each state's."""
from pathlib import Path
import pandas as pd
from names import state as norm

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "source"


def load():
    """{"source": str, "label": str, "india": {breakdown: {group: share}}, "states": {state: {group: share}}}"""
    out = dict(source="", label="Share of population (Census 2011)", india={}, states={})
    f = SRC / "benchmarks.xlsx"
    if f.exists():
        b = pd.read_excel(f).dropna(subset=["group", "share_pct"])
        for r in b.itertuples():
            out["india"].setdefault(str(r.breakdown), {})[str(r.group)] = float(r.share_pct)
        out["source"] = "; ".join(sorted(b.source.dropna().astype(str).unique()))
    g = SRC / "census2011_groups.xlsx"
    if g.exists():
        s = pd.read_excel(g)
        s.columns = [str(c).strip().lower() for c in s.columns]
        for r in s.dropna(subset=["state", "group", "share"]).itertuples():
            out["states"].setdefault(norm(r.state), {})[str(r.group)] = float(r.share)
    return out
