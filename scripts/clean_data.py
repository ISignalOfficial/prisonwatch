"""Clean the 7 undertrial sheets into one uniform format.
in : data/source/<topic>.xlsx
out: data/clean/<topic>.xlsx  (sheet 'data' + sheet 'notes'), data/clean/states.xlsx
"""
import re
import warnings
from pathlib import Path
import pandas as pd
import numpy as np
from names import state, tidy

warnings.simplefilter("ignore", FutureWarning)

ROOT = Path(__file__).resolve().parents[1] / "data"
SRC, OUT = ROOT / "source", ROOT / "clean"
OUT.mkdir(exist_ok=True)
LOG = []

# ---------------- states ----------------
UTS = {"Andaman & Nicobar Islands", "Chandigarh", "Dadra & Nagar Haveli", "Daman & Diu",
       "Dadra & Nagar Haveli and Daman & Diu", "Delhi", "Ladakh", "Lakshadweep", "Puducherry"}
NOTE_STATE = {
    "Dadra & Nagar Haveli": "Merged with Daman & Diu from 2020",
    "Daman & Diu": "Merged with Dadra & Nagar Haveli from 2020",
    "Dadra & Nagar Haveli and Daman & Diu": "Merged UT, data from 2020",
    "Jammu & Kashmir": "State until 2018; UT from 2019 (Ladakh separated)",
    "Ladakh": "UT from 2019; separate data from 2020",
    "Telangana": "Formed 2014; earlier figures are within Andhra Pradesh",
    "Delhi": "NCT of Delhi; counted with UTs",
}




def state_type(name, year):
    if name in ("All India", "All States", "All UTs"):
        return "Total"
    if name == "Jammu & Kashmir":  # NCRB counts J&K among States up to 2019 (UT totals only add up that way)
        return "UT" if year >= 2020 else "State"
    return "UT" if name in UTS else "State"


# ---------------- values ----------------
def parse_count(v):
    """-> (number or NaN, note)"""
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return np.nan, "blank in source"
    s = str(v).strip()
    if s == "Not published by NCRB":
        return np.nan, "Not published by NCRB"
    if re.fullmatch(r"-+|NA|ΝΑ|N\.A\.", s):
        return np.nan, "not reported by state"
    if s == "O":
        return 0.0, "'O' in source read as 0"
    try:
        return float(s), ""
    except ValueError:
        return np.nan, f"illegible in source ({s})"


def read(name):
    f = SRC / f"{name.replace(' ', '_')}.xlsx"
    df = pd.read_excel(f, dtype=str)
    before = len(df)
    df = df[pd.to_numeric(df.Year, errors="coerce").notna()].copy()
    if len(df) < before:
        LOG.append(f"{name}: dropped {before - len(df)} junk rows with no year")
    df["year"] = pd.to_numeric(df.Year).astype(int)
    scol = [c for c in df.columns if c.lower().startswith("state")][0]
    df["state"] = df[scol].map(state)
    early = (df.state == "Dadra & Nagar Haveli and Daman & Diu") & (df.year < 2020)
    if early.any():  # merged UT did not exist yet: these rows are Dadra & Nagar Haveli (matches other sheets)
        df.loc[early, "state"] = "Dadra & Nagar Haveli"
        LOG.append(f"{name}: {early.sum()} pre-2020 rows labelled as merged DNH&DD relabelled Dadra & Nagar Haveli")
    df["state_type"] = [state_type(s, y) for s, y in zip(df.state, df.year)]
    ccol = [c for c in df.columns if c.lower() == "count"][0]
    parsed = df[ccol].map(parse_count)
    df["count"] = [p[0] for p in parsed]
    df["note"] = [p[1] for p in parsed]
    return df


def drop_dupes(df, keys, name):
    d = df.duplicated(keys, keep="last")
    if d.any():
        LOG.append(f"{name}: dropped {d.sum()} duplicate rows (kept the copy that matches the state sums)")
    return df[~d]


def fix_from_total(df, keys, dim, name):
    """If exactly one category is missing/illegible and the total exists, recover it as total - others."""
    for k, g in df.groupby(keys):
        tot = g[g[dim] == "Total"]["count"]
        parts = g[g[dim] != "Total"]
        miss = parts[parts["count"].isna() & parts.note.str.startswith("illegible")]
        if len(tot) == 1 and len(miss) == 1 and parts["count"].notna().sum() == len(parts) - 1:
            val = tot.iloc[0] - parts["count"].sum()
            i = miss.index[0]
            LOG.append(f"{name}: {k} {df.at[i, dim]} recovered as total minus others = {val:.0f}")
            df.at[i, "count"] = val
            df.at[i, "note"] = "recovered as total minus other categories (source cell garbled)"
    return df


def fix_typos(df, keys, dim, name):
    """Parts don't add to total because of one obvious typo: a year (1990-2030) typed into a count,
    or a dropped leading '1' (off by exactly 100000). Replace that cell with total - other parts."""
    for k, g in df.groupby(keys):
        tot = g[g[dim] == "Total"]["count"]
        parts = g[g[dim] != "Total"]
        if len(tot) != 1 or parts["count"].isna().any():
            continue
        diff = parts["count"].sum() - tot.iloc[0]
        if abs(diff) <= 1:
            continue
        for i, v in parts["count"].items():
            new = v - diff
            if 1990 <= v <= 2030 and 0 <= new <= 5:
                LOG.append(f"{name}: {k} {df.at[i, dim]} {v:.0f} -> {new:.0f} (typo in source)")
                df.at[i, "count"] = new
                df.at[i, "note"] = f"corrected typo in source (the cell showed {v:.0f}); = total minus other categories"
                break
    return df


def flag_mismatch(df, keys, dim, name, tol=1):
    """Mark groups where a complete breakdown still does not add up to the total."""
    n = 0
    # years in which some state gave no breakdown: their totals legitimately exceed the summed breakdown
    gaps = set(df[(df.state_type != "Total") & (df[dim] != "Total") & df["count"].isna()].year)
    for k, g in df.groupby(keys):
        tot = g[g[dim] == "Total"]["count"]
        parts = g[g[dim] != "Total"]
        if len(tot) == 1 and parts["count"].notna().all() and len(parts) and \
                abs(parts["count"].sum() - tot.iloc[0]) > tol:
            m = g.index[g.note == ""]
            if g.state_type.iloc[0] == "Total" and g.year.iloc[0] in gaps and parts["count"].sum() < tot.iloc[0]:
                df.loc[m, "note"] = "breakdown covers only states that reported it; total includes all states"
                continue
            df.loc[m, "note"] = (f"source breakdown ({parts['count'].sum():.0f}) does not add up to "
                                 f"total ({tot.iloc[0]:.0f}); use with care")
            n += 1
    if n:
        LOG.append(f"{name}: flagged {n} state-years where the breakdown does not match the total")
    return df


def add_share(df, keys, dim, total_label="Total"):
    """share_pct = count / sum of reported categories in the group (equals the Total when complete)."""
    def f(g):
        parts = g[g[dim] != total_label]
        denom = parts["count"].sum(min_count=1)
        tot = g.loc[g[dim] == total_label, "count"]
        complete = parts["count"].notna().all() and (len(tot) == 0 or np.isclose(denom, tot.iloc[0]))
        g = g.copy()
        g["share_pct"] = (g["count"] / denom * 100).round(2) if denom and denom > 0 else np.nan
        g.loc[g[dim] == total_label, "share_pct"] = 100.0 if denom and denom > 0 else np.nan
        if not complete and parts["count"].notna().any():
            m = (g[dim] != total_label) & g["count"].notna()
            g.loc[m, "note"] = g.loc[m, "note"].where(g.loc[m, "note"] != "",
                                                     "share is of reported breakdown (some categories missing)")
        return g
    return df.groupby(keys, group_keys=False).apply(f)




def save(df, name, cols, notes):
    df = df[cols].copy()
    df["count"] = df["count"].astype("Int64")
    df = df.sort_values(["year", "state_type", "state"], ascending=[False, True, True], kind="stable")
    tord = {"Total": 0, "State": 1, "UT": 2}
    df = df.iloc[np.lexsort((df.state.values, df.state_type.map(tord).values, -df.year.values))]
    with pd.ExcelWriter(OUT / f"{name}.xlsx") as w:
        df.to_excel(w, sheet_name="data", index=False)
        pd.DataFrame({"notes": notes}).to_excel(w, sheet_name="notes", index=False)
    LOG.append(f"{name}: {len(df)} rows, {df.year.min()}-{df.year.max()}, {df['count'].isna().sum()} blank counts")
    return df


CASTE_2012 = {  # NCRB PSI 2012, Table 5.2 (undertrials) cols 16-20: SC, ST, OBC, Others, Total
    "Andhra Pradesh": [1851, 1085, 3296, 2319, 8551], "Arunachal Pradesh": [4, 32, 5, 26, 67],
    "Assam": [982, 1078, 1240, 1798, 5098], "Bihar": [5333, 1505, 10280, 7271, 24389],
    "Chhattisgarh": [1974, 3034, 2757, 1034, 8799], "Goa": [14, 10, 95, 217, 336],
    "Gujarat": [1188, 1119, 2423, 1883, 6613], "Haryana": [2420, 777, 2120, 4934, 10251],
    "Himachal Pradesh": [208, 33, 95, 428, 764], "Jammu & Kashmir": [153, 207, 75, 1572, 2007],
    "Jharkhand": [2218, 3650, 3862, 3305, 13035], "Karnataka": [909, 644, 320, 7067, 8940],
    "Kerala": [364, 257, 1927, 1617, 4165], "Madhya Pradesh": [3690, 3479, 5277, 5173, 17619],
    "Maharashtra": [3261, 2609, 4192, 6364, 16426], "Manipur": [3, 145, 335, 44, 527],
    "Meghalaya": [133, 440, 12, 20, 605], "Mizoram": [12, 514, 2, 0, 528], "Nagaland": [16, 211, 4, 22, 253],
    "Odisha": [2197, 2220, 2265, 2555, 9237], "Punjab": [4285, 2331, 3332, 5425, 15373],
    "Rajasthan": [3131, 2557, 4712, 2770, 13170], "Sikkim": [24, 44, 54, 26, 148],
    "Tamil Nadu": [3442, 898, 2879, 775, 7994], "Tripura": [65, 91, 58, 138, 352],
    "Uttar Pradesh": [14363, 3293, 19500, 16665, 53821], "Uttarakhand": [238, 156, 370, 1098, 1862],
    "West Bengal": [2476, 1313, 2136, 8052, 13977], "All States": [54954, 33732, 73623, 82598, 244907],
    "Andaman & Nicobar Islands": [0, 0, 0, 366, 366], "Chandigarh": [112, 0, 99, 262, 473],
    "Dadra & Nagar Haveli": [4, 13, 9, 11, 37], "Daman & Diu": [2, 1, 3, 5, 11],
    "Delhi": [2067, 149, 1896, 4775, 8887], "Lakshadweep": [0, 0, 0, 0, 0], "Puducherry": [58, 5, 93, 20, 176],
    "All UTs": [2243, 168, 2100, 5439, 9950], "All India": [57197, 33900, 75723, 88037, 254857],
}

COMMON_NOTES = [
    "Source: NCRB Prison Statistics India (PSI), figures as on 31 December of each year.",
    "count = number of undertrial prisoners. Blank count = not available; see the note column for why.",
    "share_pct = count as % of the sum of reported categories for that state-year (equals % of total when complete).",
    "state_type: State / UT / Total. Totals rows: All India, All States, All UTs.",
    "Jammu & Kashmir is a State to 2018 and a UT from 2019. Dadra & Nagar Haveli and Daman & Diu merged in 2020.",
]

# ---------------- 1. inmate population ----------------
df = read("inmate population")
df = df[~((df.year == 2018) & (df.Count == "Total (All India)"))]
df["inmate_type"] = df["Type of Inmate"].map(tidy)
df["gender"] = df["Gender"].map(tidy)
df = drop_dupes(df, ["year", "state", "inmate_type", "gender"], "inmate population")
df = flag_mismatch(df, ["year", "state", "inmate_type"], "gender", "inmate population")
tot = df[(df.inmate_type == "Total") & (df.gender == "Total")].set_index(["year", "state"])["count"]
df["share_pct"] = [round(c / tot.get((y, s), np.nan) * 100, 2) if tot.get((y, s), 0) else np.nan
                   for c, y, s in zip(df["count"], df.year, df.state)]
save(df, "inmate_population", ["year", "state", "state_type", "inmate_type", "gender", "count", "share_pct", "note"],
     COMMON_NOTES + ["Indian nationals only (NCRB Table 3.1), so totals are a little below the other sheets.",
                     "share_pct = % of all inmates (all types, all genders) in that state-year."])

# ---------------- 2-4. education / religion / caste ----------------
for name, col, out in [("education", "Education Profile", "education"), ("religion", "Religion", "religion"),
                       ("caste", "Caste", "caste")]:
    df = read(name)
    df[out] = df[col].map(tidy)
    df = drop_dupes(df, ["year", "state", out], name)
    if name == "caste":  # source sheet had 2012 caste shifted one column in 19 states; use PSI 2012 itself
        n = 0
        for s, vals in CASTE_2012.items():
            for cat, v in zip(["SC", "ST", "OBC", "Others", "Total"], vals):
                m = (df.year == 2012) & (df.state == s) & (df.caste == cat)
                assert m.sum() == 1, (s, cat)
                if df.loc[m, "count"].iloc[0] != v:
                    df.loc[m, ["count", "note"]] = [v, "corrected from NCRB PSI 2012 Table 5.2 (source sheet was shifted)"]
                    n += 1
        LOG.append(f"caste: replaced {n} 2012 cells with NCRB PSI 2012 Table 5.2 values")
    df = fix_from_total(df, ["year", "state"], out, name)
    if name == "religion":  # dropped leading '1' in source; sum of states = 1,29,457 confirms Hindu
        for s, v in [("All India", 129754), ("All States", 129457)]:
            i = df.index[(df.year == 1999) & (df.state == s) & (df.religion == "Hindu")][0]
            LOG.append(f"religion: 1999 {s} Hindu {df.at[i, 'count']:.0f} -> {v} (dropped digit; matches state sums)")
            df.at[i, "count"] = v
            df.at[i, "note"] = "corrected dropped digit in source; matches sum of states"
    df = fix_typos(df, ["year", "state"], out, name)
    df = flag_mismatch(df, ["year", "state"], out, name)
    df = add_share(df, ["year", "state"], out)
    RULE = ("Coverage: undertrials held in the states that reported {0}, as a share of all undertrials in India. "
            "Where coverage is below 95%, the note under the chart on the site names that year, and any change between two years "
            "is counted only over the states that reported {0} in both years.")
    extra = {"religion": ["Religion and caste were not published by NCRB for 2016 (rows kept, count blank).",
                          "Maharashtra gave no religion breakdown from 2018 to 2024.", RULE.format("religion")],
             "caste": ["Religion and caste were not published by NCRB for 2016 (rows kept, count blank).",
                       "Maharashtra gave no caste breakdown from 2018 to 2024.",
                       "In 2024 Arunachal, Himachal, Karnataka, Maharashtra, Uttarakhand and Delhi gave no caste breakdown.", RULE.format("caste"),
                       "2012 caste was shifted one column in the source sheet; replaced with NCRB PSI 2012 Table 5.2 (verified)."],
             "education": []}[name]
    save(df, out, ["year", "state", "state_type", out, "count", "share_pct", "note"], COMMON_NOTES + extra)

# ---------------- 5. age ----------------
df = read("age")
df = df[df.Category != "Share"].copy()              # shares are recomputed
df["gender"] = df.Category.map(tidy)
df["age_group"] = df["Age Group"].map(tidy).str.replace(" Years and Above", "+ years").str.replace(" Years", " years")
df = drop_dupes(df, ["year", "state", "gender", "age_group"], "age")
# 2005-2015 have no 'Total' age row: add it (sum of age groups) so every year has the same rows
have = set(map(tuple, df[df.age_group == "Total"][["year", "state", "gender"]].values))
add = []
for (y, s, g), grp in df[df.age_group != "Total"].groupby(["year", "state", "gender"]):
    if (y, s, g) not in have:
        add.append({"year": y, "state": s, "state_type": grp.state_type.iloc[0], "gender": g, "age_group": "Total",
                    "count": grp["count"].sum(min_count=1), "note": "computed as sum of age groups"})
if add:
    df = pd.concat([df, pd.DataFrame(add)], ignore_index=True)
    LOG.append(f"age: added {len(add)} Total rows (sum of age groups) for years that lacked them")
df = add_share(df, ["year", "state", "gender"], "age_group")
save(df, "age", ["year", "state", "state_type", "gender", "age_group", "count", "share_pct", "note"],
     COMMON_NOTES + ["Gender split (Male/Female) is available only for 2005-2015; later years have Total only.",
                     "share_pct = % of undertrials of that gender in the state-year."])

# ---------------- 6. confinement ----------------
df = read("confinement duration")
df["duration"] = df["duration"].map(tidy).str.replace("Upto", "Up to")
df["gender"] = df["category"].map(tidy)
df = drop_dupes(df, ["year", "state", "duration", "gender"], "confinement")
df = add_share(df, ["year", "state", "gender"], "duration")
save(df, "confinement_duration", ["year", "state", "state_type", "duration", "gender", "count", "share_pct", "note"],
     COMMON_NOTES + ["share_pct = % of undertrials of that gender in the state-year (e.g. % of women undertrials held 1-2 years)."])

# ---------------- 7. offences ----------------
df = read("offences")
OFF = {"C.H. not Amoun-ting To Murder": "Culpable homicide not amounting to murder",
       "C.H. not Amounting to Murder": "Culpable homicide not amounting to murder",
       "Attempt To Murder": "Attempt to murder", "Attempt to Murder": "Attempt to murder",
       "Prep. And Assembly for Dacoity": "Preparation & assembly for dacoity",
       "Prep. and Assembly for Dacoity": "Preparation & assembly for dacoity",
       "Thefts": "Theft", "Kidnapping & Abduction": "Kidnapping & abduction",
       "Assault on Women with intent to outrage her Modesty": "Assault on women to outrage modesty",
       "Insult to the Modesty of Women": "Insult to the modesty of women",
       "Cruelty by Husband or Relatives of Husband": "Cruelty by husband or relatives",
       "Criminal Breach of Trust": "Criminal breach of trust", "Dowry Deaths": "Dowry deaths",
       "Attempt to commit CH": "Attempt to commit culpable homicide", "Organised Crime": "Organised crime",
       "Petty Organised Crime": "Petty organised crime", "Terrorist Act": "Terrorist act",
       "Sexual Harassment": "Sexual harassment"}
GRP = {"Offences Affecting the Human Body": "Human body", "Offences against Property": "Property",
       "Offences against Public Tranquility": "Public tranquility",
       "Offences Relating to Documents & Property Marks": "Documents & property marks",
       "Other Crime Against Women": "Other crimes against women",
       "Total Other Crime Against Women": "Other crimes against women",
       "Undertrials of offences against women": "All crimes against women (overlaps other groups)",
       "Other IPC Crimes": "Other IPC/BNS crimes", "Total Undertrials (IPC Crimes)": "All IPC/BNS crimes"}
df["offence_group"] = df.Category.map(tidy).map(GRP)
o = df.Offence.map(tidy)
new = o.str.endswith("(new head, 2024)")
o = o.str.replace(" (new head, 2024)", "", regex=False)
df["offence"] = o.map(lambda x: OFF.get(x, x))
df.loc[new, "note"] = "new BNS offence head from 2024"
df["row_type"] = "offence"
df.loc[df.offence.isin(["Total", "Total Other Crime Against Women"]), "row_type"] = "group total"
df.loc[df.offence == "Total Other Crime Against Women", "offence"] = "Total"
df.loc[df.offence_group == "All IPC/BNS crimes", ["row_type", "offence"]] = ["grand total", "Total"]
df.loc[df.offence_group.str.startswith("All crimes against women"), ["row_type", "offence"]] = ["memo total", "Total"]
df.loc[df.offence == "Other IPC Crimes", "offence"] = "Other IPC/BNS crimes"
df["law"] = np.where(df.year >= 2024, "BNS + IPC", "IPC")
df = drop_dupes(df, ["year", "state", "offence_group", "offence"], "offences")
# recompute garbled / missing group totals from their parts
for (y, s, g), grp in df[df.row_type.isin(["offence", "group total"])].groupby(["year", "state", "offence_group"]):
    t = grp[grp.row_type == "group total"]
    p = grp[grp.row_type == "offence"]
    if len(t) == 1 and np.isnan(t["count"].iloc[0]) and len(p) and p["count"].notna().all():
        i = t.index[0]
        df.at[i, "count"] = p["count"].sum()
        df.at[i, "note"] = "recomputed as sum of offences (source total garbled/blank)"
        LOG.append(f"offences: {y} {s} {g} total recomputed = {p['count'].sum():.0f}")
gt = df[df.row_type == "grand total"].set_index(["year", "state"])["count"]
df["share_pct"] = [round(c / gt.get((y, s), np.nan) * 100, 2) if gt.get((y, s), 0) else np.nan
                   for c, y, s in zip(df["count"], df.year, df.state)]
save(df, "offences", ["year", "state", "state_type", "law", "offence_group", "offence", "row_type", "count",
                      "share_pct", "note"],
     COMMON_NOTES + [
         "IPC/BNS offences only. Undertrials held under special & local laws (NDPS, Arms Act etc.) are NOT in this sheet.",
         "row_type: offence / group total / grand total / memo total. Add up only 'offence' rows, or only 'group total' rows plus single-offence groups.",
         "'All crimes against women' is a memo total that overlaps other groups (rape, dowry deaths etc.); do not add it.",
         "From 2024 NCRB combines BNS and IPC (law column). New BNS heads are flagged in the note column.",
         "share_pct = % of all IPC/BNS undertrials in the state-year."])

# ---------------- states list + Census 2011 population ----------------
# One row per state/UT per boundary period, so a (state, year) pair always finds exactly one row.
# Population = Census 2011, re-cut to the boundaries the state had in that period.
P = {  # Census 2011 (final) for today's boundaries
    "Andhra Pradesh": 49577103, "Telangana": 35003674, "Arunachal Pradesh": 1383727, "Assam": 31205576,
    "Bihar": 104099452, "Chhattisgarh": 25545198, "Goa": 1458545, "Gujarat": 60439692, "Haryana": 25351462,
    "Himachal Pradesh": 6864602, "Jharkhand": 32988134, "Karnataka": 61095297, "Kerala": 33406061,
    "Madhya Pradesh": 72626809, "Maharashtra": 112374333,
    "Manipur": 2855794,  # official total incl. estimated Mao-Maram, Paomata, Purul (2,570,390 excludes them)
    "Meghalaya": 2966889,
    "Mizoram": 1097206, "Nagaland": 1978502, "Odisha": 41974219, "Punjab": 27743338, "Rajasthan": 68548437,
    "Sikkim": 610577, "Tamil Nadu": 72147030, "Tripura": 3673917, "Uttar Pradesh": 199812341,
    "Uttarakhand": 10086292, "West Bengal": 91276115,
    "Andaman & Nicobar Islands": 380581, "Chandigarh": 1055450, "Delhi": 16787941, "Lakshadweep": 64473,
    "Puducherry": 1247953, "Dadra & Nagar Haveli": 343709, "Daman & Diu": 243247,
    "Jammu & Kashmir (incl. Ladakh)": 12541302, "Ladakh": 133487 + 140802,  # Leh + Kargil districts
}
P["Jammu & Kashmir"] = P["Jammu & Kashmir (incl. Ladakh)"] - P["Ladakh"]
P["Dadra & Nagar Haveli and Daman & Diu"] = P["Dadra & Nagar Haveli"] + P["Daman & Diu"]
INDIA = 1210854977
_gap = INDIA - sum(v for k, v in P.items() if k not in ("Jammu & Kashmir", "Ladakh",
                                                      "Dadra & Nagar Haveli and Daman & Diu"))
assert abs(_gap) <= 2, _gap  # states/UTs must add up to Census 2011 India total

FIRST, LAST = 1997, 2100  # 2100 = still current
SPLIT = "Census 2011 population re-cut to these boundaries"
periods = [  # state, type, from, to, population, boundary note
    ("Andhra Pradesh", "State", FIRST, 2013, P["Andhra Pradesh"] + P["Telangana"], "Undivided Andhra Pradesh (includes Telangana)"),
    ("Andhra Pradesh", "State", 2014, LAST, P["Andhra Pradesh"], "Residuary Andhra Pradesh after Telangana formed (2 June 2014)"),
    ("Telangana", "State", 2014, LAST, P["Telangana"], "Formed 2 June 2014 from Andhra Pradesh"),
    ("Madhya Pradesh", "State", FIRST, 2000, P["Madhya Pradesh"] + P["Chhattisgarh"], "Undivided (includes Chhattisgarh)"),
    ("Madhya Pradesh", "State", 2001, LAST, P["Madhya Pradesh"], "After Chhattisgarh formed (Nov 2000)"),
    ("Chhattisgarh", "State", 2001, LAST, P["Chhattisgarh"], "Formed 1 Nov 2000 from Madhya Pradesh"),
    ("Bihar", "State", FIRST, 2000, P["Bihar"] + P["Jharkhand"], "Undivided (includes Jharkhand)"),
    ("Bihar", "State", 2001, LAST, P["Bihar"], "After Jharkhand formed (Nov 2000)"),
    ("Jharkhand", "State", 2001, LAST, P["Jharkhand"], "Formed 15 Nov 2000 from Bihar"),
    ("Uttar Pradesh", "State", FIRST, 2000, P["Uttar Pradesh"] + P["Uttarakhand"], "Undivided (includes Uttarakhand)"),
    ("Uttar Pradesh", "State", 2001, LAST, P["Uttar Pradesh"], "After Uttarakhand formed (Nov 2000)"),
    ("Uttarakhand", "State", 2001, LAST, P["Uttarakhand"], "Formed 9 Nov 2000 from Uttar Pradesh (as Uttaranchal)"),
    ("Jammu & Kashmir", "State", FIRST, 2019, P["Jammu & Kashmir (incl. Ladakh)"], "State, includes Ladakh (NCRB counts it with States up to 2019)"),
    ("Jammu & Kashmir", "UT", 2020, LAST, P["Jammu & Kashmir"], "UT from 31 Oct 2019, without Ladakh; NCRB counts it with UTs from 2020"),
    ("Ladakh", "UT", 2020, LAST, P["Ladakh"], "UT from 31 Oct 2019 (Leh + Kargil); separate NCRB data from 2020"),
    ("Dadra & Nagar Haveli", "UT", FIRST, 2019, P["Dadra & Nagar Haveli"], "Separate UT until merger (26 Jan 2020)"),
    ("Daman & Diu", "UT", FIRST, 2019, P["Daman & Diu"], "Separate UT until merger (26 Jan 2020)"),
    ("Dadra & Nagar Haveli and Daman & Diu", "UT", 2020, LAST, P["Dadra & Nagar Haveli and Daman & Diu"], "Merged UT from 26 Jan 2020"),
]
done = {p[0] for p in periods}
RENAMED = {"Odisha": "Called Orissa until 2011", "Puducherry": "Called Pondicherry until 2006",
           "Delhi": "NCT of Delhi; NCRB counts it with UTs"}
for s, v in P.items():
    if s in done or "(" in s:
        continue
    periods.append((s, "UT" if s in UTS else "State", FIRST, LAST, v, RENAMED.get(s, "No boundary change since 1997")))
st = pd.DataFrame(periods, columns=["state", "state_type", "from_year", "to_year", "population_2011", "boundary_note"])
# totals for each period of the union: All India fixed; All UTs / All States depend on J&K and mergers
ut_pre = sum(r.population_2011 for r in st.itertuples() if r.state_type == "UT" and r.from_year <= 2019 <= r.to_year)
ut_post = sum(r.population_2011 for r in st.itertuples() if r.state_type == "UT" and r.from_year <= 2020 <= r.to_year)
st = pd.concat([st, pd.DataFrame([
    ("All India", "Total", FIRST, LAST, INDIA, "Census 2011 total"),
    ("All States", "Total", FIRST, 2019, INDIA - ut_pre, "J&K counted as a State"),
    ("All States", "Total", 2020, LAST, INDIA - ut_post, "J&K and Ladakh counted as UTs"),
    ("All UTs", "Total", FIRST, 2019, ut_pre, "7 UTs (DNH and Daman & Diu separate)"),
    ("All UTs", "Total", 2020, LAST, ut_post, "8 UTs incl. J&K and Ladakh; DNH & DD merged"),
], columns=st.columns)], ignore_index=True)
st["population_source"] = np.where(st.boundary_note.str.contains("Undivided|includes|Residuary|J&K|Leh|merger|Merged|without"),
                                   SPLIT, "Census 2011")
st["to_year"] = st.to_year.where(st.to_year != LAST, None)
tord = {"Total": 0, "State": 1, "UT": 2}
st = st.iloc[np.lexsort((st.from_year.values, st.state.values, st.state_type.map(tord).values))]
for c in ["from_year", "to_year"]:
    st[c] = st[c].astype("Int64")

# every (state, year) in the data must find exactly one period
miss = []
for f in OUT.glob("*.xlsx"):
    if f.stem == "states":
        continue
    d = pd.read_excel(f, sheet_name="data")[["state", "year"]].drop_duplicates()
    for s, y in d.itertuples(index=False):
        m = st[(st.state == s) & (st.from_year <= y) & (st.to_year.fillna(9999) >= y)]
        if len(m) != 1:
            miss.append((f.stem, s, y, len(m)))
LOG.append(f"states: {len(st)} rows; state-years without exactly one match: {len(miss)} {miss[:5]}")

# rates per 100,000 people: each year's own population when data/source/population.xlsx exists (see population.py)
if (SRC / "population.xlsx").exists():
    POP_NOTES = ["Rates per 100,000 people on the site use each year's own population from data/source/population.xlsx "
                 "(matched to these boundary periods), and are labelled 'per 100,000 people (population of that year)'.",
                 "population_2011 below is kept for reference only."]
else:
    POP_NOTES = ["Rate per 100,000 people = count / population_2011 * 100000. Census 2011 is far from most years "
                 "(India's population grew about 15% by 2024), so the site shows rates for the latest year only, "
                 "labelled 'per 100,000 people (Census 2011)'. Add data/source/population.xlsx (year, state, population, source) "
                 "to use each year's own population."]
with pd.ExcelWriter(OUT / "states.xlsx") as w:
    st.to_excel(w, sheet_name="states", index=False)
    pd.DataFrame({"notes": [
        "One row per state/UT per boundary period. Match a data row where state = state and from_year <= year <= to_year (blank to_year = still current).",
        "population_2011 = Census 2011 population for the boundaries that state had in that period (e.g. undivided Andhra Pradesh up to 2013).",
        "Splits: AP -> AP + Telangana (2014); MP -> MP + Chhattisgarh, Bihar -> Bihar + Jharkhand, UP -> UP + Uttarakhand (2001 in NCRB data); J&K -> J&K + Ladakh (2020 in NCRB data). Merger: DNH + Daman & Diu (2020).",
        *POP_NOTES,
        "Andhra Pradesh / Telangana split uses the official post-2014 figures (includes the 7 Khammam mandals moved to AP). Ladakh = Leh + Kargil districts.",
        "Do not compare an undivided state (e.g. AP 2013) directly with its later residuary state (AP 2014) without noting the boundary change.",
    ]}).to_excel(w, sheet_name="notes", index=False)

# coverage of each breakdown: undertrials in the states that reported it, as a % of all undertrials in India (coverage.py)
from coverage import coverage, BREAKDOWNS
from rules import COVER_MIN
COV = coverage()
for key, (file, _, _) in BREAKDOWNS.items():
    f = OUT / f"{file}.xlsx"
    d = pd.read_excel(f, sheet_name="data")
    n = pd.read_excel(f, sheet_name="notes")
    cv = COV[key]
    d["coverage_pct"] = d.year.map(lambda y: cv[int(y)][0] if int(y) in cv else None)
    d["missing_states"] = d.year.map(lambda y: "; ".join(cv[int(y)][1]) if int(y) in cv else None)
    d["count"] = d["count"].astype("Int64")
    extra = [f"coverage_pct = undertrials held in the states that reported this breakdown in the year, as a % of all undertrials in India "
             f"(the same for every row of a year). missing_states = states and UTs with undertrials that gave no breakdown that year. "
             f"On the site a year below {COVER_MIN}% is named in the note under the chart, and a change between two years is counted only over "
             f"the states that reported in both years. Blank = nothing published for that year."]
    with pd.ExcelWriter(f) as w:
        d.to_excel(w, sheet_name="data", index=False)
        pd.concat([n, pd.DataFrame({"notes": extra})], ignore_index=True).to_excel(w, sheet_name="notes", index=False)
LOG.append("coverage columns added: " + ", ".join(f for f, _, _ in BREAKDOWNS.values()))

print("\n".join(LOG))
