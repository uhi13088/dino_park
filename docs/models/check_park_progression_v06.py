#!/usr/bin/env python3
"""Check finite XP arithmetic and native permission closure; no live-play claims."""
from __future__ import annotations
import itertools
import json
import re
import sys
sys.dont_write_bytecode = True
import park_progression_model_v06 as model
import render_park_progression_v06 as renderer


def validate():
    source_before = model.source_sha256()
    shared = (model.ROOT / 'packages/shared/src/constants/park.constants.ts').read_text()
    assert re.search(r'Math.floor\(200\s*\*\s*Math.pow\(level,\s*1\.8\)\)', shared), 'Shared XP curve changed'
    for path in ['packages/shared/src/constants/balance.constants.ts', 'packages/game-data/src/balance/index.ts']:
        assert re.search(r'MAX_PARK_LEVEL\s*=\s*50\b', (model.ROOT / path).read_text()), (path, 'cap changed')
    levels, goals, summary = model.level_rows(), model.goal_rows(), model.summary()
    assert len(levels) == 45 and [r['park_level'] for r in levels] == list(range(5, 50))
    assert len(goals) == len({g['id'] for g in goals}) == 180
    assert summary['early_goal_xp'] == 4800 and summary['park5_carry_xp'] == 35
    assert summary['new_goal_xp'] == 3964614 and summary['cumulative_to_park50'] == 3969414
    assert goals[-1]['cumulative_park_xp'] == summary['cumulative_to_park50']
    assert len(model.research.NODES) == 69
    assert len(model.research.all_costs()) == 239
    assert len(model.building.BUILD) + len(model.followup.SPECIAL) == 25
    assert (len(model.building.BUILD) + len(model.followup.SPECIAL)) * 25 == 625
    counts = model.acquisition.summary()
    assert counts['species'] == 83 and counts['recipes'] == 15
    assert counts['indexed_egg_targets'] == 69 and counts['repeat_egg_targets'] == 68
    assert all(r['first']['extra_park_xp'] == r['repeat']['extra_park_xp'] == 0
               for r in model.acquisition.acquisition_rows())
    assert {r['min_seconds'] // 86400 for r in model.research.all_costs() if r['min_seconds'] >= 7*86400} >= {7, 14, 21, 28}
    evidence = {track: set() for track in model.TRACKS}
    single_choice_stages = {
        'operation': set(range(5, 20)) - {*range(10, 15), 19},
        'field': set(),
        'facility': set(),
        'research': {6, 8},
    }
    three_choice_stages = {'research': {18}, 'facility': {9}}
    counter_kind = {
        'operation': 'exhibit-achievements', 'field': 'survey-reports',
        'research': 'research-ranks', 'facility': 'facility-ranks',
    }
    last_amount = {}
    last_regions = 0
    branch_count, closed_events = 0, set()
    for level in levels:
        park = level['park_level']
        local = [g for g in goals if g['park_level'] == park]
        assert [g['track'] for g in local] == list(model.TRACKS)
        assert all(type(g['xp']) is int and g['xp'] > 0 for g in local)
        expected = model.experience(park) - (35 if park == 5 else 0)
        assert sum(g['xp'] for g in local) == level['new_xp'] == expected
        if park in model.SELECTIVE_GROWTH_LEVELS:
            for first, second in itertools.permutations(local, 2):
                first_reward = model.goal_claim_xp(first)
                assert 0 < first_reward < expected
                assert model.goal_claim_xp(second) == expected // 2
                assert 0 <= expected - first_reward - model.goal_claim_xp(second) <= 1
        else:
            for order in itertools.permutations(local):
                actual_level, xp = park, 35 if park == 5 else 0
                for i, goal in enumerate(order):
                    assert actual_level >= goal['park_level']
                    xp += goal['xp']
                    if xp >= model.experience(park):
                        xp -= model.experience(park)
                        actual_level += 1
                    assert actual_level == park + (i == 3), (park, 'premature transition')
                assert actual_level == park + 1 and xp == 0
        for goal in local:
            assert goal['claim_policy'] == model.CLAIM_POLICY
            assert goal['claim_policy']['mode'] == 'manual_once'
            assert goal['claim_policy']['idempotency_key'] == ['park_id', 'goal_id']
            conditions = goal['conditions']['any_of']
            expected_choices = (
                1 if park >= 20 or park in single_choice_stages[goal['track']]
                else 3 if park in three_choice_stages.get(goal['track'], set()) else 2
            )
            assert len(conditions) == expected_choices
            if park >= 20:
                track = goal['track']
                condition = conditions[0]
                assert condition['kind'] == counter_kind[track]
                if track in last_amount:
                    assert condition['amount'] == last_amount[track] + 1
                last_amount[track] = condition['amount']
                if track == 'field':
                    assert condition['regions'] >= last_regions
                    last_regions = condition['regions']
            assert len({json.dumps(c, sort_keys=True) for c in conditions}) == len(conditions)
            if 15 <= park < 20:
                assert min(native['min_lab'] for native in goal['native_constraints']) <= 5, (
                    goal['id'], 'requires an advanced lab for every alternative',
                )
            for condition in conditions:
                native = model.native_constraints(condition)
                assert native['min_park'] <= park, (goal['id'], condition, 'future Park gate')
                assert native['min_lab'] <= level['recommended_lab'] <= 25, (goal['id'], condition, 'preparation envelope')
                assert native['extra_researchers_required'] == 0
                assert native['cost_time_policy'] == 'native_unchanged'
                for event in native['native_events']:
                    closed_events.add(tuple(event))
                    # event_closure recursively traverses Lab cap/tech rank/parent
                    # edges; missing IDs and circular definitions cannot pass.
                    closure = model.research.event_closure(tuple(event))
                    assert all(e[1] <= native['min_lab'] for e in closure if e[0] == 'lab')
                key = json.dumps(condition, sort_keys=True)
                gate_carryover = park == 17 and condition == {
                    'kind': 'building_completed', 'ref': 'gate', 'rank': 4,
                }
                if park >= 8 and not gate_carryover and condition['kind'] not in {'connected_exhibits', 'viewing_improvements'}:
                    assert key not in evidence[goal['track']], (goal['id'], 'duplicate condition in track')
                if park >= 8:
                    evidence[goal['track']].add(key)
                branch_count += 1
                assert model.condition_label(condition) and model.condition_gate_label(condition)
            assert model.goal_label(goal) == goal['label']
    operation = {g['park_level']: g['conditions']['any_of'] for g in goals if g['track'] == 'operation'}
    expected_connected = {8: 3, 9: 4, 10: 4, 11: 5, 12: 5, 13: 6, 14: 6,
                          15: 5, 17: 6, 19: 7}
    expected_viewing = {10: 1, 11: 1, 12: 1, 13: 2, 14: 2, 16: 1, 19: 2}
    for park, conditions in operation.items():
        if park >= 20:
            continue
        if park in model.SELECTIVE_GROWTH_LEVELS:
            expected_operation = {}
            if park in expected_connected:
                expected_operation['connected_exhibits'] = expected_connected[park]
            if park in expected_viewing:
                expected_operation['viewing_improvements'] = expected_viewing[park]
            if park == 18:
                expected_operation['expanded_habitat_observation'] = 1
            assert {c['kind']: c['amount'] for c in conditions} == expected_operation
        else:
            assert len(conditions) == 1
            c = conditions[0]
            assert c['kind'] == 'paid_admissions' and c['ref'] == 'Park.totalVisitors'
            assert c['amount'] == 100*(park - 4)**2
    # Explicit integration milestones cannot regress to eggs-only evidence.
    assert last_amount == {'facility': 42, 'research': 33, 'field': 41, 'operation': 37}
    assert last_regions == 5
    kinds = {10: {'owned_individual'}, 15: {'recipe_received', 'mission_reward_claimed'}}
    for park, required in kinds.items():
        field = next(g for g in goals if g['park_level'] == park and g['track'] == 'field')
        assert {c['kind'] for c in field['conditions']['any_of']} == required
    at15 = next(g for g in goals if g['park_level'] == 15 and g['track'] == 'field')
    assert at15['conditions']['any_of'][0]['ref'] == 'mission.mutation-crater.basic-mutation-cell.v1'
    assert model.native_constraints(at15['conditions']['any_of'][0])['min_park'] == 15
    livyatan = next(r for r in model.acquisition.acquisition_rows() if r['species_id'] == 'livyatan')
    assert livyatan['first']['kind'] == 'egg_mission' and livyatan['first']['reward_eggs'] == 1
    for chapter in ['chapter-4', 'chapter-5', 'chapter-6']:
        info = model.story_requirements(chapter)
        assert info['park_is_recommendation'] and not info['all_endings_required']
        closure = model.native_constraints({'kind': 'story_completed', 'ref': chapter, 'amount': 1})
        assert 'indominus-rex' not in closure['species_refs'] and 'livyatan' not in closure['species_refs']
    assert model.story_requirements('chapter-6')['completion_mode'] == 'one_selected_branch'
    # A concrete witness selects the last available research alternative. Even all
    # native tech ancestors in that witness do not require every maxed node.
    witness = set()
    for g in goals:
        if g['track'] == 'research':
            witness |= {tuple(e) for e in model.native_constraints(g['conditions']['any_of'][-1])['native_events'] if e[0] == 'tech'}
    assert len(witness) < 239
    assert len({e[1] for e in witness}) < 69
    assert len(model.milestones()) == 7
    assert model.OUTPUT.read_text() == renderer.render(), 'Generated growth table is stale; run renderer --write'
    assert source_before == model.source_sha256(), 'Source changed during check; rerun after authors finish'
    return {'status': 'pass', **summary, 'condition_branches_checked': branch_count,
            'native_dependency_events': len(closed_events),
            'xp_claim_orders_checked': (45-len(model.SELECTIVE_GROWTH_LEVELS))*24 + len(model.SELECTIVE_GROWTH_LEVELS)*12,
            'research_witness_ranks': len(witness), 'research_witness_nodes': len({e[1] for e in witness}),
            'story_milestones': [25, 30, 35], 'source_sha256': source_before,
            'verification_limits': ['no_runtime_mutation', 'no_live_play', 'economy_and_calendar_duration_unverified']}


if __name__ == '__main__':
    print(json.dumps(validate(), ensure_ascii=False, indent=2))
