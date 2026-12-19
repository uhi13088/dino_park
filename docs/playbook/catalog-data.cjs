const assert = require('node:assert/strict');
const catalog = require('./catalog.cjs');
const shared = catalog('packages/shared/src/index.ts');
const game = catalog('packages/game-data/src/index.ts');
const support = catalog('apps/server/src/modules/great-figure/figure-support.ts');
const { quoteResearchRank, isConnectedResearch } = catalog(
  'apps/server/src/modules/research/technology-progress.ts',
);

// Resolve both collection and individual relationships against the game's full roster.
function relations(requirement) {
  const at = (level) =>
    support.relationships(game.GREAT_FIGURE_DATA.map(({ id }) => ({ figureId: id, level })));
  const max = new Map(at(support.XP_STEPS.length).map((r) => [r.name, r.percent]));
  return at(5).map((r) => ({
    name: r.name,
    group: !!r.group,
    member_ids: r.ids.map((id) => id.toUpperCase()),
    effect_label: r.label,
    value: r.percent,
    ...(r.group ? { requirement } : { max_value: max.get(r.name) }),
  }));
}

// The manual explains how to earn GP. The game supplies each profile's wallet and bonuses.
function personnel(current, rows, editorial) {
  const manual = current('great-figures');
  const gp = Object.fromEntries(rows(manual.slice(manual.indexOf('| 점수 | 지급 조건 |')), '점수'));
  const work = [];
  for (const [name, levels, points] of rows(manual, '점수')) {
    const ranges = levels.split(' / ');
    const scores = points.split(' / ');
    assert.equal(ranges.length, scores.length);
    gp[name] = ranges.map((label, i) => label + ' → ' + scores[i] + '점').join(' · ');
    work.push(name);
  }
  // The note after the work table includes ineligible starter facilities and repeat builds.
  const workRule = manual
    .split('### 연구 GP와 건설 GP')[1]
    .split('###')[0]
    .trim()
    .split('\n\n')
    .at(-1);
  const { profiles, categories, rules } = editorial;
  const relationships = relations(rules.collection_requirement);
  const figures = game.GREAT_FIGURE_DATA.map((entry) => {
    const id = entry.id.toUpperCase();
    const notes = profiles[entry.id];
    const track = shared.getGreatFigurePointTrack(entry.job);
    const unit = shared.GREAT_FIGURE_GP_TRACK_LABELS[track];
    assert(gp[unit], unit);
    assert(notes?.role && categories[entry.job], id);
    const profile = support.profileAt({ figureId: entry.id, level: 1 });
    // profileAt exposes the assigned key. A few held bonuses use another key.
    const heldKey = notes.heldKey ?? profile.key;
    const levels = support.XP_STEPS.map((xp_total, i) => {
      const level = i + 1;
      const effect = support.profileAt({ figureId: entry.id, level });
      const xp_to_next = (support.XP_STEPS[level] ?? xp_total) - xp_total;
      return {
        level,
        xp_total,
        xp_to_next,
        gold_to_next: xp_to_next * rules.gold_per_missing_xp,
        possession_value: effect.heldPercent,
        assignment_value: effect.assignedPercent,
        milestone: rules.milestones[level] ?? null,
      };
    });
    const bonuses = relationships.filter((r) => r.member_ids.includes(id));
    return {
      id,
      runtime_id: entry.id,
      name: notes.name ?? entry.nameKo,
      english_name: entry.name,
      role: notes.role,
      description: notes.description ?? entry.description,
      category_id: entry.job,
      category: categories[entry.job],
      rarity_id: entry.rarity,
      rarity: shared.CODEX_RARITY_LABELS[entry.rarity],
      recruitment: {
        gp_cost: entry.recruitCost,
        currency: 'GP',
        appearance_condition: entry.unlockCondition.description,
        kind: profile.assigned ? 'named_figure' : 'memorial_record',
        story_appearance_requires_ownership: false,
        preserve_existing_ownership: true,
      },
      possession_effect: { id: heldKey, label: profile.held, unit: '%' },
      assignment_effect: {
        id: profile.key,
        label: profile.assigned || '배정 없음',
        scope: profile.target,
        unit: '%',
        available: !!profile.assigned,
      },
      levels,
      track,
      unit,
      earn: gp[unit],
      heldCap: support.benefitCap(heldKey),
      assignedCap: profile.cap,
      pairs: bonuses.filter((r) => !r.group),
      collection: bonuses.find((r) => r.group),
    };
  });
  assert.equal(new Set(figures.map((f) => f.runtime_id)).size, game.GREAT_FIGURE_DATA.length);
  const leaders = rows(current('production-direction'), '리더').map(([label, style, benefit]) => {
    const [name, role] = label.split(' · ');
    const id = shared.PARK_LEADER_IDS.find((id) => shared.PARK_LEADERS[id].name === name);
    assert(id, name);
    const { role: group, background } = shared.PARK_LEADERS[id];
    assert.equal(role, group, 'production-direction.md 리더 직함 불일치 · ' + name);
    assert(background?.trim(), '리더 자기소개 누락 · ' + name);
    return { id, name, group, background, description: style, benefit };
  });
  assert.equal(new Set(leaders.map((l) => l.id)).size, shared.PARK_LEADER_IDS.length);
  const figureRules = {
    xp: rules.xp_sources,
    goldPerXp: rules.gold_per_missing_xp,
    workRule,
    careers: [...work, ...Object.keys(gp).filter((name) => !work.includes(name))].map((name) => [
      name,
      gp[name],
    ]),
  };
  return { leaders, figures, figureRules };
}

function technologies() {
  return game.TECHNOLOGY_CATALOG.map((t) => {
    const ranks = t.ranks.map((rank) => {
      assert(isConnectedResearch(t.id, rank.level), t.id);
      // No lab discount or leader bonuses. Early story ranks have extra opening rules.
      const quote = quoteResearchRank(t, rank, {
        parkLevel: 0,
        labLevel: 0,
        firstHero: false,
        completed: new Map(),
        activeJobs: 0,
      });
      const park = quote.unavailableReason?.match(/^파크 (Lv\.\d+)/)?.[1];
      return {
        ...rank,
        afterFirstHero: quote.afterFirstHero,
        park,
        gp: shared.getGreatFigureWorkPoints('research', rank.labLevel),
      };
    });
    return { ...t, ranks, effect: ranks.map((rank) => game.rankEffectText(t.id, rank.level)) };
  });
}

function scoutTargets(id, spots) {
  const region = game.SCOUT_REGIONS.find((r) => r.id === id);
  return spots.flatMap(([name]) => {
    const spot = region.spots.find((s) => s.name === name);
    assert(spot, name);
    return spot.missionIds.map((missionId) => {
      const mission = game.getScoutMission(missionId);
      return {
        spotId: spot.id,
        spot: name,
        title: mission.title,
        seconds: mission.seconds,
        gold: mission.gold,
        fuel: game.getScoutFuelCost(spot.id, missionId),
        research: mission.gate?.research,
        species: mission.reward.speciesId,
      };
    });
  });
}

module.exports = { policySlots: shared.policySlots, personnel, technologies, scoutTargets, game, rides: shared.PARK_DINOSAUR_RIDES };
