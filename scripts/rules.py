"""Rules the site applies to the data. Change a number here and rebuild; the pages read them from the data files."""
SMALL_MIN = 0      # 0: every state and UT is ranked, whatever its size. Set a number (e.g. 500) to show places with fewer
                   # undertrials than that but not rank them ("Small: not ranked").
COVER_MIN = 95     # a breakdown year whose reporting states hold less than this % of undertrials is named in the chart note
BNS_YEAR = 2024    # from this year NCRB counts IPC and BNS offences together

RULES = dict(small_min=SMALL_MIN, cover_min=COVER_MIN, bns_year=BNS_YEAR)
