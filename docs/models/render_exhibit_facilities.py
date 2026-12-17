"""Export the balance.md security, aviary and aquarium rows used by both game clients."""
import json
from pathlib import Path
import check_building_progression_v06 as building
from followup_content_model_v06 import special_upgrade


def plan(key, level):
    center = key == "security"
    row = building.upgrade(key, level) if center else special_upgrade(key, level)
    return dict(targetLevel=level, gold=row["gold"],
                materials={k: row[k] for k in ("wood", "stone", "metal") if row[k]},
                seconds=row["seconds"], maintenanceCost=row["upkeep"],
                afterFirstHero=row["after_hero"],
                minimumDurationSeconds=7*86400 if level == 25 else 0,
                capacity=row["effect" if center else "capacity"],
                reductionPercent=float(building.P["security_upkeep_reduction_max"]*100*(level-1)/24)
                if center else int(row["care_reduction_percent"]))


if __name__ == '__main__':
    out = Path(__file__).resolve().parents[2] / 'packages/game-data/src/buildings/exhibit-facilities.generated.json'
    rows = {key: [plan(key, level) for level in range(1, 26)] for key in ('security', 'aerial', 'marine')}
    out.write_text(json.dumps(rows, indent=2)+'\n')
