#!/usr/bin/env python3
"""Export shared habitat measurements and species exceptions for the game."""

import argparse
import json
import sys

sys.dont_write_bytecode = True
import habitat_welfare_model_v06 as welfare


OUTPUT = welfare.followup.ROOT / "packages/game-data/src/habitat-welfare.generated.json"


def render():
    space = {medium: {} for medium in welfare.UNITS}
    for row in welfare.followup.rows(welfare.SOURCE, "welfare", "space"):
        minimum = (
            welfare.followup.AVIARY_SIZE_COSTS[row["size"]]
            if row["medium"] == "flight"
            else int(row["minimum"])
        )
        space[row["medium"]][row["size"]] = {
            "minimum": minimum,
            "adequate": int(row["adequate"]),
        }
    traits = {}
    for row in welfare.followup.rows(welfare.SOURCE, "welfare", "traits"):
        fields = {
            key: value
            for key, value in (
                ("size", row["size_override"]),
                ("companions", int(row["companions"]) if row["companions"] != "-" else "-"),
                ("sensitivity", row["sensitivity"]),
                ("policy", row["policy"]),
            )
            if value != "-"
        }
        traits[row["id"]] = fields
    aviary = [
        {
            "stage": row["tier"],
            "width": row["width"],
            "height": row["height"],
            "flightPoints": row["flight_points"],
            "animalLimit": row["max_animals"],
            "giantLimit": row["max_giants"],
        }
        for row in welfare.followup.aviary_space_tiers()
    ]
    return {"space": space, "traits": traits, "aviary": aviary}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="write the runtime data")
    mode.add_argument("--check", action="store_true", help="verify the stored runtime data (default)")
    args = parser.parse_args()
    data = render()
    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.write:
        OUTPUT.write_text(text, encoding="utf-8")
    elif not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != text:
        raise SystemExit("Habitat welfare data differs from the design. Re-run with --write.")
    print(f"Verified {len(data['traits'])} species exceptions and {len(data['aviary'])} dome stages.")
