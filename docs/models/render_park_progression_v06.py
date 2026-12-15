#!/usr/bin/env python3
"""Generate the readable growth tables from the owned canonical source only."""
from __future__ import annotations
import argparse
import json
import sys
sys.dont_write_bytecode = True
import park_progression_model_v06 as model


def mdtable(headers, rows):
    def cell(value):
        return str(value).replace('|', '&#124;').replace('\n', ' ')
    return '\n'.join(['| ' + ' | '.join(headers) + ' |', '| ' + ' | '.join('---' for _ in headers) + ' |',
                      *['| ' + ' | '.join(cell(c) for c in row) + ' |' for row in rows]])


def render():
    s = model.summary()
    goals, levels = model.goal_rows(), model.level_rows()
    lines = ['# Park5~50 성장 목표·경험치 공급표 0.6', '',
             '**[성장 정본](park-progression.md)의 게임 진행 조건과 경험치 표다.**', '',
             f'초반 {s["early_goal_xp"]:,}XP → Park5 잔여{s["park5_carry_xp"]}XP. '
             f'이후 레벨 전환 보상 {s["new_goal_xp"]:,}XP → 누적{s["cumulative_to_park50"]:,}XP, Park50 잔여0.', '',
             'Lv.6→7과 Lv.7→8은 현재 운영·탐험 경로를 완료하고 보상을 수령한다. '
             'Lv.8→50은 시설·연구·현장·운영 중 두 분야의 보상을 받는다. '
             '첫 스테고케라톱스를 받은 뒤 파크 레벨에 맞는 목표 보상을 한 번씩 받을 수 있다. '
             '레벨에 도달하기 전에 해낸 성과도 인정한다. Lv.20부터는 두 번째 XP를 받기 전에 이번 레벨의 운영 또는 탐험 성과 한 건을 채운다.', '',
             'Lv.20 이후에는 시설 완공, 기술 연구, 현장 보고서, 유료 전시와 실제 운영 개선 성과를 쌓는다. '
             '현장 보고서는 목표마다 최대 두 건까지 인정하며 단계가 오르면 더 많은 지역을 조사한다. '
             '장면 링크는 다음 이야기를 찾을 때 쓰는 안내다. '
             '파크 Lv.50 이후에도 운영·확장·수집을 이어 간다.', '',
             '## 성장 단계', '',
             mdtable(['권장 Park', '단계', '기존 콘텐츠 연결', '장면 ID'],
                     [[f'{r["park_from"]}~{r["park_to"]}', r['label'], r['focus'], ', '.join(r['story_refs']) or '—']
                      for r in model.milestones()]), '', '## 45전환 공급 합계', '',
             '단계 보상은 해당 전환에서 새로 수령하는XP다. 누적 공급은 출발 초반4,800XP를 포함한다. '
             '5→6만 잔여35를 차감하며 이후 각 행은 요구량 전체를 공급한다.', '',
             mdtable(['Park 전환', '전환 요구XP', '새 공급XP', '추가 누적XP', '초반 포함 누적XP', '권장 연구소'],
                     [[f'{r["park_level"]}→{r["next_park_level"]}', f'{model.experience(r["park_level"]):,}',
                       f'{r["new_xp"]:,}', f'{r["cumulative_new_xp"]:,}', f'{r["cumulative_park_xp"]:,}',
                       f'Lv.{r["recommended_lab"]}'] for r in levels]), '']
    for level in levels:
        park = level['park_level']
        if park in model.CURRENT_STRATEGY_LEVELS:
            lines += [f'## Park{park} → {park+1}', '',
                      f'전환 보상 {level["new_xp"]:,}XP, 수령 후 전체 누적 {level["cumulative_park_xp"]:,}XP. '
                      f'[운영·탐험 경로](park-progression.md#파크-레벨-{park}에서-{park+1}까지)에서 현재 조건을 확인한다.', '']
            continue
        if park in model.SELECTIVE_GROWTH_LEVELS:
            lines += [f'## Park{park} → {park+1}', '',
                      f'두 분야의 보상은 합계 {level["new_xp"]:,}XP다. '
                      f'두 번째 보상은 파크 레벨업까지 남은 XP를 채운다. '
                      f'수령 후 전체 누적 {level["cumulative_park_xp"]:,}XP.', '',
                      mdtable(['목표 ID / 트랙', '완료 조건', '첫 보상 XP'],
                              [[f'{g["id"]} / {model.TRACK_LABELS[g["track"]]}',
                                model.goal_condition_label(g), f'{model.goal_claim_xp(g):,}']
                               for g in goals if g['park_level'] == park]), '']
            continue
        lines += [f'## Park{park} → {park+1}', '',
                  f'권장 연구소 Lv.{level["recommended_lab"]}; 기존 선행기술·시설고도화·공사를 거친다. '
                  f'네 목표 합계 {level["new_xp"]:,}XP, 수령 후 전체 누적 {level["cumulative_park_xp"]:,}XP.', '']
        lines += [mdtable(['목표 ID / 트랙', '완료조건: 대안 중 하나', '목표XP', '추가XP 누적 / 초반 포함 누적'],
                          [[f'{g["id"]} / {model.TRACK_LABELS[g["track"]]}', model.goal_condition_label(g),
                            f'{g["xp"]:,}', f'{g["cumulative_new_xp"]:,} / {g["cumulative_park_xp"]:,}']
                           for g in goals if g['park_level'] == park]), '']
        if level['story_refs']:
            lines += ['스토리 안내: ' + ', '.join(level['story_refs']) + '. 장면XP 추가 없음·정상 선완료 인정.', '']
    lines += ['## 원천 지문', '', '```json', json.dumps(model.source_sha256(), ensure_ascii=False, indent=2), '```', '']
    return '\n'.join(lines)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    content = render()
    if args.write:
        model.OUTPUT.write_text(content)
    else:
        assert model.OUTPUT.read_text() == content, 'Generated growth view differs; run --write'
    print(json.dumps({'status': 'pass', 'output': str(model.OUTPUT.relative_to(model.ROOT)),
                      **model.summary()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
