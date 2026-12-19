// node docs/proposals/leader-specialties/policy/metrics/check.cjs
// 게임 패키지는 프로젝트에서 이미 빌드된 dist를 읽는다. 저장·게임 서버는 건드리지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {cards,scenes}=require('../check.cjs');
const {aggregate,assess,scenario,thresholds}=require('./model.cjs');
const root=path.resolve(__dirname,'../../../../..');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const rows=read('matrix.md').split('\n').filter(l=>/^\| \d\d /.test(l)).map(l=>{
  const [key,kind,need,inputs,decision,outcome,gap,...extra]=l.slice(2,-2).split(' | ');
  assert.equal(extra.length,0,key);
  const c=cards.find(t=>t.id+' '+t.name===key);
  assert(c,key);
  const fields=need.split(' ');
  assert(fields.every(t=>'돈 목표 복지 공간 지도 탐사 표 이동 계통 이력 목격'.split(' ').includes(t)),key);
  assert([inputs,decision,outcome,gap].every(t=>t&&t.length>6),key);
  return {...c,kind,fields,inputs,decision,outcome,gap};
});
function check(){
  assert.equal(rows.length,50);
  assert.deepEqual(rows.map(r=>r.id),cards.map(c=>c.id));
  assert.equal(new Set(scenes.flatMap(s=>s.plans.flatMap(p=>p.ids))).size,50);
  const counts=Object.fromEntries(['계산','예측','기록'].map(t=>[t,rows.filter(r=>r.kind===t).length]));
  assert.deepEqual(counts,{'계산':17,'예측':17,'기록':16});
  const links=[];
  for(const file of fs.readdirSync(__dirname).filter(f=>f.endsWith('.md')).concat(['../README.md','../cards.md','../examples.md'])){
    for(const m of read(file).matchAll(/\]\(([^)#]+)(?:#[^)]+)?\)/g)){
      const dest=path.resolve(__dirname,path.dirname(file),m[1]);
      assert(fs.existsSync(dest),dest);
      links.push(dest);
    }
  }
  const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' != '+y);
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const status=(d,opt)=>assess(d,0,opt).status;
  const preset=(k,n,a,w)=>scenario(k,n,a,w);
  let comparisons=0;
  for(let k=2;k<=200;k++){
    for(const n of [100,Math.max(100,20*k),Math.max(500,100*k)]){
      const d=preset(k,n,Math.ceil(n/k));
      near(sum(d.expected),n);
      assert.equal(sum(d.actual),n);
      for(let i=0;i<k;i++){
        assert.equal(assess(d,i,{previousLow:true}).status,n<20*k?'표본 대기':'기본 유지');
        comparisons++;
      }
    }
  }
  assert.equal(status(preset(12,100,8)),'표본 대기');
  assert.equal(status(preset(12,240,20)),'기본 유지');
  assert.equal(status(preset(12,240,12)),'첫 신호');
  assert.equal(status(preset(12,240,12),{previousLow:true}),'집중 소개');
  assert.equal(status(preset(12,240,13),{previousLow:true}),'기본 유지');
  assert.equal(status(preset(12,240,16),{active:true}),'한 구간 더 확인');
  assert.equal(status(preset(12,240,16),{active:true,attempts:1}),'추가 안내 중지');
  assert.equal(status(preset(12,240,17),{active:true}),'회복');
  const park=preset(2,100,8,3/7);
  near(park.expected[0],30);
  near(assess(park,0).ratio,8/30);
  assert.equal(status(park,{block:'단절',previousLow:true}),'차단 원인 우선');
  assert.equal(status(park,{previousLow:true}),'집중 소개');
  const row={weights:[3,7],possible:[true,true],counts:[8,92]};
  const group=o=>aggregate([{...row,...o}]);
  assert.equal(status(group({possible:[null,true]})),'기록 확인');
  assert.equal(status(group({missed:12})),'미관람 원인 확인');
  assert.equal(status(group({possible:[false,true],counts:[0,100]})),'접근 개선');
  assert.equal(status(group({counts:[0,0]})),'표본 대기');
  assert.equal(status(group({weights:[0,1],counts:[0,100]})),'기준 수요 확인');
  assert.equal(status(group({weights:[0,0],counts:[50,50]})),'기본 유지');
  assert.equal(status(group({weights:[10],possible:[true],counts:[100]})),'단일 전시');
  assert.throws(()=>group({possible:[false,true]}));
  const crossed=aggregate([row,{...row,weights:[7,3],counts:[92,8]}]);
  assert.equal(status(crossed),'기본 유지');
  assert.equal(status(group(row)),'첫 신호');
  const split=aggregate([{...row,counts:[3,20]},{...row,counts:[5,72]}]);
  near(park.expected[0],split.expected[0]); assert.equal(status(split),status(park));
  // 후보 수·접근 가능성·관심도가 바뀌어도 비교 인원과 가중치 총합을 보존한다.
  for(let k=2;k<=200;k++){
    const weights=Array.from({length:k},(_,i)=>((i*13+k)%31));
    const possible=weights.map((_,i)=>i%5!==0);
    const counts=possible.map((yes,i)=>yes?(3+i)%7:0);
    const d=aggregate([{weights,possible,counts,missed:k%3}]);
    near(sum(d.expected),d.n);
    assert.equal(sum(d.actual),d.n);
    near(sum(d.base),d.eligible);
    assert.equal(d.n+d.forced+d.missed,d.eligible);
  }
  const game=require(path.join(root,'packages/game-data'));
  const shared=require(path.join(root,'packages/shared'));
  const ed=game.dinosaurWelfareProfile(game.getDinosaurById('edmontosaurus'));
  const stress=[1,2].map(n=>[9,10,12,16].map(availableSpace=>{
    const x=game.assessDinosaurCohabitation({candidate:ed,residents:n===1?[]:[ed],environment:'land',availableSpace});
    return x.status==='blocked'?'거절':x.occupants[0].targetStress;
  }));
  assert.deepEqual(stress,[[15,15,15,15],['거절',23,15,0]]);
  const t=shared.estimateShuttleRoute(16,3,2,60);
  assert.equal(t.walkingSeconds,80); assert.equal(t.ridingSeconds+t.averageWaitSeconds,62);
  let normal=0,focused=0;
  for(const spot of game.FREE_SURVEY_SPOTS)for(let power=1;power<=3;power++)for(let stage=0;stage<=3;stage++){
    const odds=game.freeSurveyOdds(spot.spotId,power,stage);
    assert.equal(sum(odds),10000); normal++;
    odds.forEach((basis,i)=>{
      if(basis<=0||basis>=1000)return;
      const focus=game.freeSurveyOdds(spot.spotId,power,stage,[],spot.candidates[i].speciesId);
      assert.equal(sum(focus),10000);assert.equal(focus[i],1000);focused++;
    });
  }
  assert.equal(normal,480);assert.equal(focused,900);
  console.log({counts,links:links.length,scaleCases:199*3,comparisons,variableAccessCases:199,
    stress,walk:t.walkingSeconds,shuttle:t.ridingSeconds+t.averageWaitSeconds,normal,focused});
}
if(require.main===module)check();
module.exports={rows};
