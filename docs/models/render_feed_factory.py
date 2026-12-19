"""Export the web guide's feed mill prices, times and outputs for the runtime."""
import argparse
import json
from check_building_progression_v06 import ROOT, FEED_OUTPUT, reference_upgrade

OUTPUT = ROOT / "packages/game-data/src/production/feed-factory.generated.json"


def render():
    rows = []
    for level in range(1, 26):
        entry = reference_upgrade("feedmill", level)
        minutes, capacity = FEED_OUTPUT[level]
        rows.append(dict(level=level, batchSeconds=minutes*60, maxLots=capacity,
                         gold=entry["gold"], seconds=entry["seconds"],
                         materials={m: entry[m] for m in ("wood", "stone", "metal")},
                         minimumDurationSeconds=entry["seconds"] if level == 25 else 0))
    return json.dumps(rows, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    if parser.parse_args().write:
        OUTPUT.write_text(render())
    assert OUTPUT.read_text() == render(), "Run render_feed_factory.py --write"
