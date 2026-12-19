// 제작팀용 산식. 운영 서버와 저장 데이터에는 연결하지 않는다.
const thresholds = Object.freeze({ minTickets: 100, minExpected: 20,
  low: 0.60, recovered: 0.85, maxMiss: 0.10, maxBlocked: 0.20 });
const EPS = 1e-9;

// 한 지점·같은 비교 조건에서 집계한다. counts는 성공한 첫 도착만 담는다.
// 그룹 내 모든 표는 같은 정책 전 가중치와 동일한 접근 가능 후보를 갖는다.
function aggregate(groups) {
  if (!groups.length) throw Error('빈 구간');
  const k = groups[0].weights.length;
  const make = () => Array(k).fill(0);
  const out={eligible:0, missed:0, n:0, forced:0, base:make(), lost:make(),
    expected:make(), actual:make(), unknown:false, k};
  for (const {weights, possible, counts, missed=0} of groups) {
    if (!k || [weights,possible,counts].some(arr=>arr.length!==k) ||
        weights.some(v=>!Number.isFinite(v)||v<0) ||
        [...counts,missed].some(v=>!Number.isSafeInteger(v)||v<0)) throw Error('잘못된 집계');
    if (possible.some(v=>typeof v!=='boolean')) {out.unknown=true;continue;}
    if (counts.some((v,i)=>v&&!possible[i])) throw Error('갈 수 없는 곳에 도착. 경로 버전 확인');
    const add=(a,b)=>a+b;
    const done=counts.reduce(add,0), total=done+missed;
    out.eligible+=total;
    out.missed+=missed;
    const w=weights.some(x=>x>0)?weights:weights.map(()=>1);
    const sum=w.reduce(add,0);
    const feasible=w.map((v,i)=>possible[i]?v:0);
    const f=feasible.reduce(add,0);
    for(let i=0;i<k;i++){
      const share=total*w[i]/sum;
      out.base[i]+=share;
      if(!possible[i])out.lost[i]+=share;
    }
    if(feasible.filter(v=>v>0).length<2){
      out.forced+=done;
      continue;
    }
    out.n+=done;
    for(let i=0;i<k;i++){
      out.expected[i]+=done*feasible[i]/f;
      out.actual[i]+=counts[i];
    }
  }
  return out;
}

// 동점은 기존 방향을 유지한다. block은 현재의 휴장·경로·시야·공간·안전 제한이다.
// 판정 단위는 한 전시의 완료 구간 하나다. 구간을 마감했을 때만 상태를 저장한다.
function assess(data, i, {block='', previousLow=false, active=false, attempts=0}={}) {
  const {n,eligible,missed,k,base,lost,expected,actual}=data;
  if(!Number.isInteger(i)||i<0||i>=k)throw Error('전시 번호');
  const e=expected[i], a=actual[i], ratio=e>0?a/e:null;
  const result=status=>({status,expected:e,actual:a,ratio,n});
  if(block) return result('차단 원인 우선');
  if(data.unknown) return result('기록 확인');
  if(k<2) return result('단일 전시');
  if(eligible>=thresholds.minTickets && missed/eligible>thresholds.maxMiss+EPS)
    return result('미관람 원인 확인');
  if(base[i]>=thresholds.minExpected-EPS && lost[i]/base[i]>=thresholds.maxBlocked-EPS)
    return result('접근 개선');
  if(base[i]===0&&eligible>0) return result('기준 수요 확인');
  if(n<thresholds.minTickets||e<thresholds.minExpected-EPS) return result('표본 대기');
  if(active){
    if(ratio>=thresholds.recovered-EPS) return result('회복');
    if(attempts>=1) return result('추가 안내 중지');
    return result('한 구간 더 확인');
  }
  if(ratio<=thresholds.low+EPS) return result(previousLow?'집중 소개':'첫 신호');
  return result('기본 유지');
}

// 비교표 전용. 입장 뒤 첫 관람이 가능한 전시가 전부 열려 있는 일정한 상태를 가정한다.
function scenario(k,n,a,weight=1){
  if(!Number.isInteger(k)||k<2||!Number.isInteger(a)||a<0||a>n||weight<=0)
    throw Error('비교 입력 확인');
  const counts=Array.from({length:k},(_,i)=>i===0?a:
    Math.floor((n-a)/(k-1))+(i<=(n-a)%(k-1)?1:0));
  return aggregate([{weights:[weight,...Array(k-1).fill(1)],possible:Array(k).fill(true),counts}]);
}
if(typeof module!=='undefined')module.exports={thresholds,aggregate,assess,scenario};
