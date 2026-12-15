"""Calculate habitat welfare from catalogue traits and the current exhibit."""

from __future__ import annotations

import argparse
import json
from collections import Counter
from functools import lru_cache

import followup_content_model_v06 as followup


SOURCE = followup.ROOT / "docs/current/habitat-welfare.md"
START = "<!-- welfare:lookup:start -->"
END = "<!-- welfare:lookup:end -->"
SIZES = {"tiny": "초소형", "small": "소형", "medium": "중형", "large": "대형", "giant": "특대형"}
UNITS = {"land": "칸", "water": "수면 칸", "flight": "비행"}
POLICIES = {"group": "조건부 혼합", "same-species": "같은 종만", "solitary": "단독 1마리"}
SENSITIVITY = {"adaptive": "적응형", "normal": "보통", "sensitive": "예민"}
ENVIRONMENT_RESEARCH = {
    "desert": "care-desert",
    "volcanic": "care-volcanic",
    "glacier": "care-glacier",
}
FACILITY_RESEARCH = {**ENVIRONMENT_RESEARCH, "aerial": "care-aerial", "marine": "care-marine"}
AVIARY_TIERS = {row["tier"]: row for row in followup.aviary_space_tiers()}


def habitat_options():
    """Keep the facility and environment-research routes owned by their current sources."""
    options = {
        sid: {row["facility"]: row["min_level"] for row in json.loads(house["alternatives"])}
        for sid, house in followup.HOUSES.items()
    }
    for facility, technology in ENVIRONMENT_RESEARCH.items():
        for unlock in followup.effect.level(technology, 1)["unlocks"]:
            if unlock in options:
                options[unlock].setdefault(facility, 1)
    return options


def _space_values(medium, size):
    row = next(
        row
        for row in followup.rows(SOURCE, "welfare", "space")
        if (row["medium"], row["size"]) == (medium, size)
    )
    minimum = followup.AVIARY_SIZE_COSTS[size] if medium == "flight" else int(row["minimum"])
    return minimum, int(row["adequate"])


def _extent(options):
    media = {
        "flight" if facility == "aerial" else "water" if facility == "marine" else "land"
        for facility in options
    }
    medium, = media
    return medium


def _profile(
    sid, name, size, options, group, companions, sensitivity, policy, security_points, giant_permission
):
    medium = _extent(options)
    minimum, adequate = _space_values(medium, size)
    return {
        "species_id": sid,
        "name": name,
        "size": size,
        "size_ko": SIZES[size],
        "minimum": minimum,
        "adequate": adequate,
        "unit": UNITS[medium],
        "companions": companions,
        "sensitivity": sensitivity,
        "sensitivity_ko": SENSITIVITY[sensitivity],
        "policy": policy,
        "policy_ko": POLICIES[policy],
        "group": group,
        "facilities": options,
        "security_points": security_points,
        "giant_permission": giant_permission,
    }


def _catalogue_profile(sid, house, options, traits):
    traits = {key: value for key, value in traits.items() if value != "-"}
    group = house["group"]
    size = traits.get("size_override", house["size"])
    if group == "hybrid_carnivore" or (size == "giant" and group in {"carnivore", "marine"}):
        default_policy = "solitary"
    elif group == "carnivore":
        default_policy = "same-species"
    else:
        default_policy = "group"
    return _profile(
        sid,
        house["name"],
        size,
        options,
        group,
        int(traits.get("companions", 0)),
        traits.get("sensitivity", "normal"),
        traits.get("policy", default_policy),
        int(house["security_points"]),
        house["giant_permission"],
    )


@lru_cache(maxsize=1)
def welfare_records():
    options = habitat_options()
    traits = followup.keyed(SOURCE, "welfare", "traits")
    assert traits.keys() <= followup.HOUSES.keys(), "도감에 없는 종의 돌봄 설정이 있다"
    return {
        sid: _catalogue_profile(sid, house, options[sid], traits.get(sid, {}))
        for sid, house in followup.HOUSES.items()
    }


def _blocked(reason, **details):
    return {"status": "blocked", "reason": reason, **details}


def assess_cohabitation(
    residents,
    candidate,
    *,
    facility,
    level,
    usable_space,
    animal_limit,
    available_security,
    research=None,
    has_giant_area=False,
    aviary_tier=None,
    registered_profiles=None,
):
    """Evaluate a selected owned candidate against the current exhibit and residents.

    Resident IDs repeat for distinct individuals of the same species. Usable space
    is already measured as accessible land or suitable-depth connected water.
    Available security excludes the candidate's current placement if it is moving.
    """
    catalogue = {**(registered_profiles or {}), **welfare_records()}
    research = research or {}
    new = catalogue[candidate]
    current = [catalogue[sid] for sid in residents]
    minimum_level = new["facilities"].get(facility)
    if minimum_level is None:
        return _blocked("habitat")
    if level < minimum_level:
        return _blocked("building_level", required=minimum_level)
    technology = FACILITY_RESEARCH.get(facility)
    if technology and research.get(technology, 0) < 1:
        return _blocked("research", technology=technology, required=1)
    if new["giant_permission"] != "-":
        technology, rank = new["giant_permission"].split(":")
        if research.get(technology, 0) < int(rank):
            return _blocked("research", technology=technology, required=int(rank))
    if available_security < new["security_points"]:
        return _blocked("security", shortfall=new["security_points"] - available_security)
    for resident in current:
        if new["policy"] == "solitary" or resident["policy"] == "solitary":
            return _blocked("solitary", resident=resident["species_id"])
        if new["group"] != resident["group"]:
            return _blocked("group", resident=resident["species_id"])
        if candidate != resident["species_id"] and {new["policy"], resident["policy"]} != {"group"}:
            return _blocked("same_species", resident=resident["species_id"])

    occupants = [*current, new]
    giant_count = sum(row["size"] == "giant" for row in occupants)
    if facility == "aerial":
        if aviary_tier not in AVIARY_TIERS:
            raise ValueError("익룡 돔의 현재 공간 단계가 필요하다")
        tier = AVIARY_TIERS[aviary_tier]
        usable_space = tier["flight_points"]
        animal_limit = min(animal_limit, tier["max_animals"])
        if giant_count > tier["max_giants"]:
            return _blocked("aviary_giants", limit=tier["max_giants"])
    elif facility != "marine" and giant_count and not has_giant_area:
        return _blocked("giant_area")
    if len(occupants) > animal_limit:
        return _blocked("animal_limit", limit=animal_limit)
    required = sum(row["minimum"] for row in occupants)
    if usable_space < required:
        return _blocked("minimum_space", shortfall=required - usable_space)

    adequate = sum(row["adequate"] for row in occupants)
    space_shortfall = max(0, adequate - usable_space)
    space_stress = (60 * space_shortfall + adequate - 1) // adequate
    counts = Counter(row["species_id"] for row in occupants)
    welfare = {}
    for sid in counts:
        missing = max(0, catalogue[sid]["companions"] - counts[sid] + 1)
        welfare[sid] = {
            "missing_companions": missing,
            "target_stress": space_stress + min(30, 15 * missing),
        }
    return {
        "status": "warning" if space_shortfall or any(v["missing_companions"] for v in welfare.values()) else "allowed",
        "adequate_space_shortfall": space_shortfall,
        "welfare_by_species": welfare,
    }


def experimental_hybrid_welfare(
    parent_a_id, parent_b_id, *, lineage_id=None, registered_profiles=None
):
    """Preview or restore the same species inputs used by the 83 catalogue entries."""
    parent_ids = sorted((parent_a_id, parent_b_id))
    records = welfare_records()
    if parent_a_id == parent_b_id or not all(
        sid in records
        and followup.HOUSES[sid]["origin"] == "natural"
        and records[sid]["group"] in {"herbivore", "carnivore"}
        for sid in parent_ids
    ):
        raise ValueError("실험 합성에는 서로 다른 육상 자연종 부모가 필요하다")
    if lineage_id in records:
        raise ValueError("새 계통의 ID는 기본 도감의 종 ID와 달라야 한다")
    if lineage_id is not None and lineage_id in (registered_profiles or {}):
        registered = registered_profiles[lineage_id]
        if registered["parent_species_ids"] != parent_ids:
            raise ValueError("등록된 계통의 부모가 일치하지 않는다")
        return registered.copy()
    parents = [records[sid] for sid in parent_ids]
    size = max((parent["size"] for parent in parents), key=list(SIZES).index)
    sensitivity = max(
        (parent["sensitivity"] for parent in parents), key=list(SENSITIVITY).index
    )
    predator = any(parent["group"] == "carnivore" for parent in parents)
    facility = "carnivore" if predator else "hybrid_herb"
    group = "hybrid_carnivore" if predator else "managed_herbivore"
    profile = _profile(
        lineage_id,
        " × ".join(parent["name"] for parent in parents),
        size,
        {facility: 1},
        group,
        0,
        sensitivity,
        "solitary" if predator else "group",
        3 if predator else 0,
        "care-giant:3" if size == "giant" else "-",
    )
    profile["parent_species_ids"] = parent_ids
    return profile


def validate():
    records = welfare_records()
    assert records.keys() == followup.HOUSES.keys()
    for sid, row in records.items():
        assert 0 <= row["companions"] <= 2
        assert 0 < row["minimum"] <= row["adequate"]
        assert row["policy"] != "solitary" or row["companions"] == 0
        assert row["group"] != "carnivore" or row["policy"] != "group"
        if followup.HOUSES[sid]["size"] == "giant" and row["unit"] == "비행":
            assert row["companions"] == 0
    assert records["iguanodon"]["sensitivity"] == "adaptive"
    assert records["edmontosaurus"]["companions"] == 1
    assert records["compsognathus"]["companions"] == 2
    assert records["compsognathus"]["size"] == "tiny"
    assert records["tyrannosaurus-rex"]["policy"] == "solitary"

    grassland = dict(facility="grassland", level=1, animal_limit=4, available_security=3)
    assert assess_cohabitation(["parasaurolophus"], "iguanodon", usable_space=9, **grassland)["status"] == "allowed"
    crowded = assess_cohabitation(["parasaurolophus"], "iguanodon", usable_space=7, **grassland)
    assert crowded["status"] == "warning" and crowded["adequate_space_shortfall"] == 1
    assert crowded["welfare_by_species"]["parasaurolophus"]["target_stress"] == 8
    assert assess_cohabitation(["parasaurolophus"], "iguanodon", usable_space=5, **grassland) == {
        "status": "blocked", "reason": "minimum_space", "shortfall": 1,
    }
    assert assess_cohabitation(["parasaurolophus"], "tyrannosaurus-rex", usable_space=30, **grassland)["reason"] == "habitat"
    future_id = "test-new-herbivore"
    new_house = dict(name="테스트 자연종", size="medium", group="herbivore", security_points=0, giant_permission="-")
    future_species = _catalogue_profile(future_id, new_house, {"grassland": 1}, {})
    assert (future_species["policy"], future_species["sensitivity"], future_species["companions"]) == ("group", "normal", 0)
    assert assess_cohabitation(
        ["parasaurolophus"], future_id, usable_space=9, **grassland,
        registered_profiles={future_id: future_species},
    )["status"] == "allowed"

    alone = assess_cohabitation([], "edmontosaurus", usable_space=9, **grassland)
    pair = assess_cohabitation(["edmontosaurus"], "edmontosaurus", usable_space=10, **grassland)
    room = assess_cohabitation(["edmontosaurus"], "edmontosaurus", usable_space=16, **grassland)
    assert [case["welfare_by_species"]["edmontosaurus"]["target_stress"] for case in (alone, pair, room)] == [15, 23, 0]
    glacier = {**grassland, "facility": "glacier", "usable_space": 16}
    assert assess_cohabitation(["edmontosaurus"], "pachycephalosaurus", **glacier)["reason"] == "research"
    glacier["research"] = {"care-glacier": 1}
    assert assess_cohabitation(["edmontosaurus"], "pachycephalosaurus", **glacier)["status"] == "warning"
    assert assess_cohabitation(["edmontosaurus"], "utahraptor", **glacier)["reason"] == "group"

    carnivore = {**grassland, "facility": "carnivore", "usable_space": 25}
    assert assess_cohabitation(["velociraptor"], "velociraptor", **carnivore)["status"] == "allowed"
    assert assess_cohabitation(["velociraptor"], "deinonychus", **carnivore)["reason"] == "same_species"
    assert assess_cohabitation([], "velociraptor", **{**carnivore, "available_security": 0})["reason"] == "security"
    assert assess_cohabitation([], "tyrannosaurus-rex", **carnivore, research={"care-giant": 2})["reason"] == "giant_area"

    aviary = dict(
        facility="aerial", level=15, usable_space=0, animal_limit=9, available_security=3,
        research={"care-aerial": 1, "care-giant": 3},
    )
    assert assess_cohabitation([], "quetzalcoatlus", **aviary, aviary_tier=4)["reason"] == "aviary_giants"
    assert assess_cohabitation([], "quetzalcoatlus", **aviary, aviary_tier=5)["status"] == "allowed"
    assert assess_cohabitation(["quetzalcoatlus"], "quetzalcoatlus", **aviary, aviary_tier=5)["reason"] == "aviary_giants"

    calm = experimental_hybrid_welfare("parasaurolophus", "iguanodon", lineage_id="test-a")
    assert (calm["minimum"], calm["adequate"], calm["companions"]) == (3, 4, 0)
    assert calm == experimental_hybrid_welfare("iguanodon", "parasaurolophus", lineage_id="test-a")
    dangerous = experimental_hybrid_welfare("tyrannosaurus-rex", "triceratops", lineage_id="risk")
    assert (dangerous["minimum"], dangerous["adequate"], dangerous["policy"]) == (16, 25, "solitary")
    other = experimental_hybrid_welfare("triceratops", "stegosaurus", lineage_id="test-b")
    registered = {"test-a": calm, "test-b": other, "risk": dangerous}
    assert calm == experimental_hybrid_welfare(
        "iguanodon",
        "parasaurolophus",
        lineage_id="test-a",
        registered_profiles=registered,
    )
    managed = {**grassland, "facility": "hybrid_herb", "usable_space": 12, "registered_profiles": registered}
    assert assess_cohabitation(["stegoceratops"], "test-a", **managed)["status"] == "allowed"
    assert assess_cohabitation(["test-a"], "test-b", **managed)["status"] == "allowed"
    assert assess_cohabitation(
        ["velociraptor"], "risk", **carnivore, research={"care-giant": 3},
        has_giant_area=True, registered_profiles=registered,
    )["reason"] == "solitary"


def render():
    records = welfare_records()
    lines = [
        f"## 도감 {len(records)}종 사육표",
        "",
        "| 공룡 | 크기 | 한 마리 최소 / 적정 | 필요한 동료 | 민감도 | 합사 방식 |",
        "| --- | --- | ---: | ---: | --- | --- |",
    ]
    for row in records.values():
        space = f"{row['minimum']} / {row['adequate']} {row['unit']}"
        if row["unit"] == "비행":
            space = f"비행 공간 {row['minimum']} / {row['adequate']}"
        lines.append(
            f"| {row['name']} | {row['size_ko']} | {space} | {row['companions']}마리 "
            f"| {row['sensitivity_ko']} | {row['policy_ko']} |"
        )
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    validate()
    text = SOURCE.read_text()
    before, rest = text.split(START, 1)
    _, after = rest.split(END, 1)
    updated = before + START + "\n\n" + render() + "\n\n" + END + after
    if args.write:
        SOURCE.write_text(updated)
    elif updated != text:
        raise SystemExit("도감 사육표를 --write로 갱신해주세요.")
    print(f"사육 기준 {len(welfare_records())}종 · 상태별 합사 판정 · 신규 종과 계통 검증")


if __name__ == "__main__":
    main()
