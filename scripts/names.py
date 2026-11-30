"""State names as written in the NCRB tables, and the one spelling used everywhere else."""

STATE_MAP = {
    "a & n islands": "Andaman & Nicobar Islands", "chhatisgarh": "Chhattisgarh", "lakshdweep": "Lakshadweep",
    "d & n haveli": "Dadra & Nagar Haveli", "daman & diu": "Daman & Diu",
    "d & n haveli and daman & diu": "Dadra & Nagar Haveli and Daman & Diu",
    "dnh & daman diu": "Dadra & Nagar Haveli and Daman & Diu",
    "total (all india)": "All India", "total (states)": "All States", "total (uts)": "All UTs",
}
TOTALS = {"All India", "All States", "All UTs"}

# the source sheets, the columns each must have, and the columns that name a category
SHEETS = {
    "inmate_population": (["Year", "State", "Type of Inmate", "Gender", "Count"], ["Type of Inmate", "Gender"]),
    "confinement_duration": (["Year", "State", "duration", "category", "count"], ["duration", "category"]),
    "education": (["Year", "State", "Education Profile", "Count"], ["Education Profile"]),
    "age": (["Year", "State UT", "Category", "Age Group", "Count"], ["Category", "Age Group"]),
    "religion": (["Year", "State", "Religion", "Count"], ["Religion"]),
    "caste": (["Year", "State", "Caste", "Count"], ["Caste"]),
    "offences": (["Year", "State", "Category", "Offence", "count"], ["Category", "Offence"]),
}
HEADLINE = ["Year", "Undertrials", "Prisoners"]


def tidy(s):
    return " ".join(str(s).split())


def state(s):
    s = tidy(s)
    return STATE_MAP.get(s.lower(), s)
