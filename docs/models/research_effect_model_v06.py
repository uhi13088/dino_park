"""Read the v0.6 effect specification and perform planning arithmetic.

Markdown remains the source of truth. This helper neither configures the game
nor implements missions, account state, rewards, migrations, or concurrency.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from fractions import Fraction as F
from functools import lru_cache
from pathlib import Path

sys.dont_write_bytecode = True
import research_cost_model_v06 as cost

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "docs/current/research-effects.md"
TEXT = SOURCE.read_text()
building = cost.building


def marked_table(text, namespace, name):
    opening, closing = f"<!-- {namespace}:{name} -->", f"<!-- /{namespace}:{name} -->"
    assert text.count(opening) == text.count(closing) == 1, (namespace, name, "marker count")
    block = text.split(opening)[1].split(closing)[0]
    lines = [line for line in block.splitlines() if line.startswith("|")]
    cells = [[cell.strip().replace(r"\|", "|") for cell in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
             for line in lines]
    assert len(cells) >= 3 and len(cells[0]) == len(set(cells[0])), name
    assert all(len(row) == len(cells[0]) for row in cells), (name, "column count")
    assert all(re.fullmatch(r":?-+:?", cell) for cell in cells[1]), name
    return [dict(zip(cells[0], row)) for row in cells[2:]]


def json_cell(text):
    return json.loads(text, parse_float=F)


REGISTRY_ROWS = marked_table(TEXT, "effects", "registry")
REGISTRY = {row["id"]: {**row, "stacking": json_cell(row["stacking"]),
                         "availability": json_cell(row["availability"])} for row in REGISTRY_ROWS}
LEVELS = {}
for node_id in REGISTRY:
    LEVELS[node_id] = []
    for raw in marked_table(TEXT, "effects", "node:" + node_id):
        LEVELS[node_id].append({**raw, "level": int(raw["level"]), "value": json_cell(raw["value"]),
                               "unlocks": json_cell(raw["unlocks"]), "contract": json_cell(raw["contract"])})
BASE_ROWS = marked_table(cost.TEXT, "tech", "effects")
BASE = {row["id"]: row for row in BASE_ROWS}
STRUCTURED = {node_id: {**definition, "levels": LEVELS[node_id]} for node_id, definition in REGISTRY.items()}


def all_effects():
    """Return all active definitions, retaining each structured rank's original unit."""
    scalar = {node_id: {"id": node_id, "kind": "preserved_scalar", "source_type": "tech:effects",
                       "levels": [{"level": rank, "value": F(row[f"Lv.{rank}"]),
                                   "unit": row["효과"], "effect": row["효과"], "unlocks": [], "contract": {}}
                                  for rank in range(1, int(cost.NODES[node_id]["max"]) + 1)]}
              for node_id, row in BASE.items()}
    return {**scalar, **STRUCTURED}


def level(node_id, rank):
    assert node_id in LEVELS and 1 <= rank <= len(LEVELS[node_id]), (node_id, rank)
    row = LEVELS[node_id][rank - 1]
    assert row["level"] == rank
    return row


def value(node_id, rank, default=0):
    assert node_id in cost.NODES and 0 <= rank <= int(cost.NODES[node_id]["max"]), (node_id, rank)
    if not rank:
        return F(default)
    return F(level(node_id, rank)["value"] if node_id in LEVELS else BASE[node_id][f"Lv.{rank}"])


def ratio(node_id, rank):
    unit = BASE[node_id]["효과"] if node_id in BASE else level(node_id, max(1, rank))["unit"]
    assert "%" in unit, (node_id, rank, "permission/count/seconds is not a percentage")
    return value(node_id, rank) / 100


def permissions():
    """Return permission definitions with their unique declaring technology rank."""
    return [(node_id, row["level"], permission)
            for node_id, rows in LEVELS.items() for row in rows
            for permission in row["contract"].get("permissions", [])]


@lru_cache(None)
def catalog_data():
    catalog, provenance = building.source_catalog()
    script = ("const g=require('./packages/game-data/dist/index.js');"
              "const s=require('./packages/shared/dist/index.js');"
              "process.stdout.write(JSON.stringify({recipes:g.SYNTHESIS_RECIPES,rules:g.SYNTHESIS_RULES,"
              "giantPermits:Object.fromEntries(g.DINOSAUR_DATA.map(d=>[d.id,g.giantPermit(d)])),"
              "materials:s.ResearchMaterial,qualities:s.MaterialQuality,initialGrid:s.INITIAL_GRID_SIZE}));")
    extra = json.loads(subprocess.check_output(["node", "-e", script], cwd=ROOT, text=True))
    return {**catalog, **extra}, provenance


def vault_capacity(vault_level, finance_rank=0):
    return int(building.primary("vault", vault_level) * (1 + ratio("ops-finance", finance_rank)))


def material_capacity(warehouse_level, storage_rank=0):
    if warehouse_level == 0:
        return int(building.P["initial_material_capacity"])
    return int(building.primary("warehouse", warehouse_level) * (1 + ratio("ops-storage", storage_rank)))


def batch_lots(batch_rank=0):
    return int(value("ops-batch", batch_rank, building.P["max_lots"]))


def production(building_id, building_level, lots, processing_rank=0, batch_rank=0):
    assert 1 <= lots <= batch_lots(batch_rank)
    result = dict(building.production(building_id, building_level, lots))
    if building_id != "feedmill":
        result["seconds"] = building.ceil(result["seconds"] * (1 - ratio("ops-processing", processing_rank)))
    return result


def construction_seconds(building_id, target_level, admin_level=0, research_rank=0, *, first=False):
    base = building.upgrade(building_id, target_level)["seconds"]
    if first:
        return base
    if building_id == "admin":
        admin_level = min(admin_level, max(0, target_level - 1))
    admin = F(0) if not admin_level else building.primary("admin", admin_level) / 100
    seconds = building.ceil(base * (1 - admin) * (1 - ratio("ops-construction", research_rank)), 15)
    return max(int(building.P["final_upgrade_min_seconds"]), seconds) if target_level == 25 else seconds


def incubation_seconds(base, hatchery_level=0, research_rank=0, *, first=False):
    if first:
        return int(base)
    reduction = F(0) if not hatchery_level else building.P["incubation_reduction_max"] * F(hatchery_level - 1, 24)
    return max(1, building.ceil(F(base) * (1 - reduction) * (1 - ratio("care-incubation", research_rank))))


def hatching_slots(hatchery_level=0, research_rank=0):
    return (1 if not hatchery_level else building.primary("hatchery", hatchery_level)
            + int(value("care-hatch-capacity", research_rank)))


def upkeep_ratio(security_level=0, upkeep_rank=0, isolation_rank=0, environment_id="care-desert", environment_rank=0, *, risky=True):
    assert REGISTRY[environment_id]["kind"] == "environment_unlock_and_upkeep"
    result = (1 - ratio("care-upkeep", upkeep_rank)) * (1 - ratio(environment_id, environment_rank))
    if risky:
        security = F(0) if not security_level else building.P["security_upkeep_reduction_max"] * F(security_level - 1, 24)
        result *= (1 - security) * (1 - ratio("care-isolation", isolation_rank))
    return result


def visitor_rate(base_demand, gate_level, occupied_zones, foodcourt_level=0,
                 entry_rank=0, marketing_rank=0, flow_rank=0,
                 theme_program_rank=0, *, theme_eligible=False):
    """Illustrative rate algebra; callers supply an already validated demand."""
    food = F(0) if not foodcourt_level else building.primary("foodcourt", foodcourt_level) / 100
    theme = ratio("ops-exhibitions", theme_program_rank) if theme_eligible else F(0)
    demand = F(base_demand) * (1 + food + ratio("ops-marketing", marketing_rank) + theme)
    gate = building.primary("gate", gate_level) * (1 + ratio("ops-entry", entry_rank))
    capacity = building.exhibit_capacity(occupied_zones)
    seconds = value("ops-flow", flow_rank, building.P["visit_seconds"])
    viewing = capacity * 60 / seconds
    return {"demand": demand, "gate": gate, "exhibit_per_minute": viewing,
            "visitors_per_minute": min(demand, gate, viewing), "physical_capacity": capacity}


def discounted_positive(amount, percent):
    assert amount >= 0 and 0 <= percent < 100
    return 0 if not amount else max(1, building.ceil(F(amount) * (1 - F(percent) / 100)))


def synthesis_gold(base, budget_rank=0, *, first=False):
    return base if first else discounted_positive(base, value("gene-synthesis-budget", budget_rank))


def synthesis_dna(base, result_id, quantification_rank=0, legendary_rank=0, *, first=False):
    if first:
        return base
    extra = F(0)
    if legendary_rank == int(cost.NODES["gene-combination-legendary"]["max"]):
        special = level("gene-combination-legendary", legendary_rank)
        if result_id in special["unlocks"]:
            extra = F(special["value"])
    cap = value("gene-dna-quantification", int(cost.NODES["gene-dna-quantification"]["max"])) + value("gene-combination-legendary", 3)
    return discounted_positive(base, min(cap, value("gene-dna-quantification", quantification_rank) + extra))


def failure_refund(actual_spend, percent, *, stabilized=False):
    assert actual_spend >= 0 and 0 <= percent <= 100
    return actual_spend if stabilized else int(F(actual_spend) * F(percent) / 100)

# Player-facing rules shared by the in-game next-rank view and the handbook.
LIVE_EFFECTS = {
    "care-giant":[
        "초대형 초식공룡을 전시할 수 있다. 넓힌 초원 안에 가로와 세로가 네 칸씩 이어지는 빈자리가 필요하다.",
        "초대형 육식공룡도 전시할 수 있다. 종에 맞는 서식지와 넉넉한 공간을 준비한다.",
        "초대형 익룡과 해양 생물, 하이브리드도 전시할 수 있다. 초대형 익룡은 익룡 돔 5단계에 한 마리까지 들어간다.",
    ],
    **{key:[permission,"이 환경에 전시한 공룡의 유지비를 추가로 5% 절약한다.","이 환경에 전시한 공룡의 유지비를 추가로 10% 절약한다."] for key,permission in {
        "care-desert":"사막 서식지를 지어 오우라노사우루스와 코엘로피시스를 전시할 수 있다.",
        "care-glacier":"빙하 서식지를 지어 에드몬토사우루스, 파키케팔로사우루스, 유타랩터를 전시할 수 있다.",
        "care-volcanic":"화산 서식지를 지어 케라토사우루스, 마준가사우루스, 카르노타우루스, 아크로칸토사우루스를 전시할 수 있다.",
        "care-aerial":"익룡 돔을 지을 수 있다. 초대형 익룡을 전시하려면 돔을 5단계로 넓히고 거대종 사육 Lv.3을 완료한다.",
        "care-marine":"해양관을 지을 수 있다. 초대형 해양 생물을 전시하려면 거대종 사육 Lv.3도 필요하다.",
    }.items()},

    "ops-engineering":"DNA 연구소·금고·창고의 강화 상한 Lv.{v}",
    "ops-entry":"정문 처리량 {v}% 증가",
    "ops-construction":"건물 공사 시간 {v}% 단축",
    "ops-maintenance":"시설 유지비 {v}% 절약",
    "ops-materials":"건설 자재 {v}% 절약",
    "ops-marketing":"관람 수요 {v}% 증가",
    "ops-processing":"목재·석재·금속 생산 시간 {v}% 단축",
    "ops-batch":"목재·석재·금속 기본 최대 {v}회분",
    "ops-building-budget":"건물 건설·강화 골드 {v}% 절약",
    "care-adaptation":"호환 서식지의 허기 증가와 행복도 감소 속도 {v}% 완화",
    "care-upkeep":"공룡 유지비 {v}% 절약",
    "care-incubation":"일반 원종 알 부화 시간 {v}% 단축",
    "care-hatch-capacity":"부화장 완공 시 동시 부화 칸 +{v}",
    "care-isolation":"위험종 유지비 {v}% 절약",
    "gene-study-budget":"기술 연구비 {v}% 절약",
    "gene-study-protocol":"기술 연구 시간 {v}% 단축",
    "gene-analysis":["변이 분화구의 기초 변이세포 채집 개방","영웅 실험 합성과 파라 룩스 재현 개방","전설 실험 합성 개방"],
    "ops-land": ["섬 부지 매입비 "+str(4*i)+"% 절약" for i in range(1,6)],
    "ops-comfort": "관람길 편의시설이 동시에 받는 손님 {v}% 증가",
    "ops-exhibitions": ["초식 친구들 전시를 열면 관람 수요 3% 증가", "거인의 발자국 전시를 열면 관람 수요 6% 증가", "두 테마 중 운영 중인 전시의 관람 수요 10% 증가"],
    "ops-offline": "비접속 입장 비율에 {v}%p 가산 후 3으로 나눔 (최대 평소의 ⅓)",
    "ops-procurement":"일반 자재 구입 단가 {v}% 할인",
    "ops-flow":"평균 관람 시간 {v}초",
    "ops-view-facilities":"관람대 최대 {v}곳 건설",
    "ops-storage":"창고가 있으면 자재별 보관량 {v}% 증가",
    "ops-finance":"금고가 있으면 골드 한도 {v}% 증가",
    "care-nutrition":"급식 시 행복도 추가 회복 +{v}",
    "care-interaction":"교감 시 행복도 추가 회복 +{v}",
    "care-group-feeding":"전시 중인 공룡을 골라 최대 {v}마리까지 사료 재고로 급식",
    "care-group-interaction":"전시 공룡 최대 {v}마리와 한 번에 교감",
    "care-transfer":"전시 공룡 최대 {v}마리를 함께 이동. 한 마리라도 배치할 수 없으면 모두 원래 자리에 남는다.",
    "care-feeding-plans":"이 기기에 급식 조를 {v}개까지 저장. 불러온 조를 확인하고 직접 급식한다.",
    "care-nursery":["일반 알에서 부화한 공룡의 돌봄 시간 "+t+" 유예" for t in ("30분","1시간","2시간")],
    "exp-risk-reading":["파견 전 필요한 대응력과 배정 가능한 인원 확인","준비비와 연료를 쓴 뒤 잔량까지 확인","보고서 반복 제한과 성장 성과 한도까지 확인"],
    "exp-clue-comparison":"열린 조사 중 기본 시간이 짧은 {v}건을 비교하고 해당 장소로 바로 이동",
    "exp-objective-choice":["단서 비교에서 원종 알 조사만 골라 보기","연구 재료 조사도 골라 보기","기본 1시간 이내 조사도 골라 보기"],
    "exp-collection":"첫 전시 후 기초 DNA 두 곳을 재조사하면 하급 DNA {v}개 추가",
    "gene-combination-foundation":["영웅 실험 합성 시간 1% 단축과 안키로덕터 재현","영웅 실험 합성 시간 2% 단축과 카르노랩터 재현","영웅 실험 합성 시간 3% 단축"],
    "gene-combination-special":"미등록 계통의 실험 합성비 {v}% 추가 할인",
    "gene-combination-legendary":"전설 실험 합성에 쓰는 DNA {v}% 추가 절약. 기본 성공률은 10%다.",
    "gene-dna-quantification":"반복·실험 합성의 DNA {v}% 절약. 필요한 수량은 올림한다.",
    "gene-preservation":"실패 시 소모한 재료의 {v}% 반환. 품질별 소수점은 버리고 안정제는 돌려받지 못한다.",
    "gene-synthesis-budget":"반복·실험 합성 골드 {v}% 절약",
    "gene-culture":"반복·실험 합성 시간 {v}% 단축",
}
@lru_cache(None)
def target_names():
    # Terrestrial targets in the technology table and additional coastal and
    # cliff missions all unlock through the same research ranks.
    houses = marked_table((ROOT / 'docs/current/buildings.md').read_text(), 'housing', 'species')
    names = {h['id']: h['name'] for h in houses}
    targets = {}
    for node_id, definition in STRUCTURED.items():
        if definition['kind'] == 'natural_species_mission_unlock':
            for row in definition['levels']:
                targets[node_id, row['level']] = [names[k] for k in row['contract']['new_unlocks']]
    extra = marked_table((ROOT / 'docs/current/dinosaur-acquisition.md').read_text(), 'acquisition', 'extra-natural-targets')
    for item in extra:
        node_id, level = item['required_research'].split(':')
        targets[node_id, int(level)].append(names[item['species']])
    return targets


def player_effect(node_id, row):
    if REGISTRY.get(node_id, {}).get('kind') == 'natural_species_mission_unlock':
        names = target_names()[node_id, row['level']]
        return '지정 조사에 ' + '·'.join(names) + ' 추가. 해당 스팟에 파견해 선택한 종의 알 1개를 받는다.'
    template=LIVE_EFFECTS.get(node_id)
    if isinstance(template,list):
        return template[row["level"]-1]
    if template:
        return template.format(v=int(row["value"]))
    if node_id in BASE:
        return row["effect"]+" "+str(row["value"])
    text=row["effect"].replace(";", " ·").replace(":", " · ")
    if node_id == "exp-evidence-validation":
        text=re.sub(r"서로 연결된 판단\d+구간, ", "", text)
    text=text.replace("  "," ").replace("/성공.", " 회수.")
    for key,name in [("mutation_cell","변이세포"),("stabilizer","안정제"),("culture","배양액"),("catalyst","합성촉매"),("dna","DNA")]:
        text=text.replace(key,name)
    return text
