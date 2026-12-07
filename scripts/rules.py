"""Rules the site applies to the data. Change a number here and rebuild; the pages read them from the data files."""
SMALL_MIN = 500    # a place with fewer undertrials than this in a year is shown but not ranked ("Small: not ranked")
COVER_MIN = 95     # a breakdown year whose reporting states hold less than this % of undertrials is drawn hollow
BNS_YEAR = 2024    # from this year NCRB counts IPC and BNS offences together

RULES = dict(small_min=SMALL_MIN, cover_min=COVER_MIN, bns_year=BNS_YEAR)
