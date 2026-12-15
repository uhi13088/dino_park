"""Shared pacing for the cost tables, handbook and runtime catalog.

Keep the scripted opening. Later tiers increase by required lab level and rank,
rather than jumping to week-long minimums on the third rank of a starter skill.
"""
from math import ceil

# Required lab: baseline minutes, gold, wood, stone, metal. Ranks after 1 add 10%.
BANDS = {
    5:(4,1100,7,5,1), 6:(6,1350,8,6,1), 7:(8,1600,9,7,2),
    8:(12,1900,10,8,2), 10:(20,2300,12,10,3), 12:(50,3900,16,13,4),
    15:(180,7600,24,18,6), 18:(540,15000,40,30,10),
    20:(1440,38000,64,48,18), 23:(2880,72000,96,72,24),
    25:(5760,135000,150,110,38),
}
# Keep the introductory encounters, including the first marine exhibition.
def research(data, lab, rank, old_floor):
    if lab < 5:
        return old_floor
    minutes,gold,*material=BANDS[lab]
    weight=9+rank
    data.update(seconds=minutes*6*weight, gold=gold*weight//10)
    for key,value in zip(('wood','stone','metal'),material):
        data[key]=ceil(value*weight/10) if key!='metal' or data[key] else 0
    return data['seconds']//2

# DNA lab upgrades from Lv.6. Other buildings have their own progression.
LAB_UPGRADES = [
    (18000,20),(22000,30),(26000,45),(30000,60),(36000,90),
    (42000,120),(48000,150),(54000,180),(62000,240),(72000,300),
    (84000,360),(96000,480),(110000,600),(130000,720),(160000,900),
    (210000,1200),(270000,1440),(360000,2160),(480000,2880),(650000,4320),
]
def lab_upgrade(result, level):
    if level>=6:
        gold,minutes=LAB_UPGRADES[level-6]
        result.update(gold=gold, seconds=minutes*60)
