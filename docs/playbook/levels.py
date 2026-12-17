"""Read regular and special facility levels from the progression models."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'models'))
import followup_content_model_v06 as model

output = []
for code, definition in {**model.building.BUILD, **model.SPECIAL}.items():
    special = code in model.SPECIAL
    levels = []
    for level in range(1, 26):
        r = (model.special_upgrade if special else model.building.reference_upgrade)(code, level)
        effect = (f'수용 {r["capacity"]} / 악화 {level - 1}% 완화'
                  if special else model.building.effect_text(code, level))
        levels.append([level, *[int(r[key]) for key in
                       ('gold', 'wood', 'stone', 'metal', 'seconds', 'upkeep')], effect])
    output.append(dict(code=code, name=definition.get("건물", definition.get("name")),
                       special=special, levels=levels))
print(json.dumps(output, ensure_ascii=False))
