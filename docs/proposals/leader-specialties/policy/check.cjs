// 기획 자료만 읽는다. node docs/proposals/leader-specialties/policy/check.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const missions = require('../../../../packages/game-data/src/research/park-guide-missions.json');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const cards = read('cards.md').split(/^### /m).slice(1).map(block => {
  const [heading, ...lines] = block.trim().split('\n');
  const [id, name] = heading.split(' · ');
  const values = Object.fromEntries(lines.filter(l=>l.startsWith('- **')).map(l=>l.slice(4).split('** ')));
  const [field, axis, mode] = values['담당'].split(' · ');
  const [leader, extra] = values['연계'].split(' — ');
  const [reward, source] = values['획득'].split(String.fromCharCode(96));
  const [title, unlock] = reward.trim().split(' — ');
  const conflicts = [...values['함께 장착 불가'].matchAll(/\d\d/g)].map(m=>m[0]);
  return { id, name, field, axis, mode, leader, extra, title, unlock, source, conflicts,
    when: values['발동'], effect: values['효과'], ask: values['직접 결정'], cost: values['확인할 결과'] };
});
const scenes = read('examples.md').split(/^## /m).slice(1).map(block => {
  const [head, factLine, table] = block.trim().split('\n\n');
  const [name, building] = head.split(' · ');
  const [,title,fact] = factLine.split('**');
  const plans = table.split('\n').slice(2).map(row => {
    const [label, numbers, field, advice, auto, manual] = row.slice(1,-1).split('|').map(s=>s.trim());
    return {label, ids:numbers.split(' '), field, advice, auto, manual};
  });
  return {name, building, title, fact:fact.trim(), plans};
});
const byId = new Map(cards.map(c=>[c.id,c]));
const axes = new Map();
const leaders = new Set(['알렉스','미라','레오','이네스','소라','나디아','유진','마테오']);
const advisers = new Set(['경영','건축','교통','탐험','유전공학','사육','보안','관광']);
function check() {
  assert.equal(cards.length,50);
  assert.equal(byId.size,50);
  assert.equal(new Set(cards.map(c=>c.name)).size,50);
  assert.equal(missions.length,30);
  assert.equal(new Set(cards.slice(6).map(c=>c.source)).size,44);
  assert.deepEqual(new Set(cards.map(c=>c.leader)),leaders);
  assert.deepEqual(new Set(cards.map(c=>c.field)),advisers);
  for (const [i,c] of cards.entries()) {
    assert.equal(String(i+1).padStart(2,'0'),c.id);
    assert(Object.values(c).every(Boolean),c.id);
    assert(['비교','배정','보호','기록'].includes(c.mode),c.id);
    if (i<6) assert.equal(c.source,'starter');
    else if (i<36) {
      const m = missions.find(m=>m.id===c.source);
      assert(m,c.id);
      assert.equal(c.title,'Lv.'+m.level+' '+m.title,c.id);
      assert.equal(c.unlock,m.action,c.id);
    } else {
      assert.equal(c.source.startsWith('rebuild-'),i>=46);
      assert(![...leaders].some(name=>c.unlock.includes(name)),c.id);
    }
    axes.set(c.axis,(axes.get(c.axis)||0)+1);
    assert.deepEqual(c.conflicts,cards.filter(t=>c!==t&&t.axis===c.axis).map(t=>t.id),c.id);
  }
  assert.equal(new Set(cards.slice(0,6).map(c=>c.axis)).size,6);
  let pairs=0,blocked=0;
  for(const a of cards) for(const b of cards) if(a.id<b.id) {
    pairs++;
    const clash = a.conflicts.includes(b.id);
    assert.equal(clash,b.conflicts.includes(a.id));
    if(clash) blocked++;
  }
  assert.equal(scenes.length,8);
  assert.deepEqual(new Set(scenes.map(s=>s.name)),leaders);
  const reach = new Set();
  const plans = scenes.flatMap(s=>s.plans);
  for(const scene of scenes) {
    assert(scene.plans.length>=2);
    for(const p of scene.plans) {
      assert(p.ids.length<=6 && p.ids.length>0 && advisers.has(p.field) && Object.values(p).every(Boolean));
      assert.equal(new Set(p.ids.map(id=>byId.get(id).axis)).size,p.ids.length,p.label);
      p.ids.forEach(id=>reach.add(id));
    }
  }
  assert.equal(reach.size,50);
  // 한 결정에서 카드를 0장 또는 1장만 고르는 경우의 수를 구한 뒤, 실제 열거와 비교한다.
  const counts=[1,0,0,0,0,0,0];
  for(const size of axes.values()) for(let k=6;k>0;k--) counts[k]+=size*counts[k-1];
  const enumerated=[1,0,0,0,0,0,0];
  const keys=cards.map(c=>[...axes.keys()].indexOf(c.axis));
  const used=new Uint8Array(axes.size);
  function visit(start,k) {
    for(let i=start;i<keys.length;i++) {
      const x=keys[i];
      if(used[x]) continue;
      enumerated[k]++;
      if(k<6) {used[x]=1;visit(i+1,k+1);used[x]=0;}
    }
  }
  visit(0,1);
  assert.deepEqual(counts,enumerated);
  console.log({cards:cards.length, missions:missions.length, decisions:axes.size,
    exclusiveGroups:[...axes.values()].filter(size=>size>1).length,
    pairs, blocked, compatible:pairs-blocked, allowedBySize:counts,
    leaders:scenes.length, plans:plans.length, covered:reach.size});
}
if (require.main===module) check();
module.exports={cards, scenes};
