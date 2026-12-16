import { useState } from 'react';
import { PARK_LEADER_IDS, PARK_LEADERS, type ParkLeaderId } from '@dino-park/shared';
import { useSelectParkLeader } from '@/api/queries/parkRides';

const firstInvestment: Record<ParkLeaderId, string> = {
  alex: '두 번째 초원에 이구아노돈을 전시해 보세요.',
  mira: '벌목장과 채석장부터 마련해 보세요.',
  leo: '아직 없는 자연종의 알을 먼저 찾아보세요.',
  ines: '합성에 필요한 유전 연구부터 준비해 보세요.',
  sora: '두 전시의 관람길을 연결하고 손님 분산을 살펴보세요.',
  nadia: '재료가 많이 드는 공사 전에 생산을 맡겨 보세요.',
  yujin: '이구아노돈을 부화시키고 두 번째 전시 자리를 확보하세요.',
  mateo: '파라 탑승 체험관으로 체험료를 받아 보세요.',
};
export default function ParkLeaderChoices({ onChosen }: { onChosen: () => void }) {
  const [selectedId, setSelectedId] = useState<ParkLeaderId>('alex');
  const choose = useSelectParkLeader();
  const leader = PARK_LEADERS[selectedId];

  return (
    <div className="park-leader-choices">
      <div className="park-leader-choices__roster" role="group" aria-label="리더 후보">
        {PARK_LEADER_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={selectedId === id}
            disabled={choose.isPending}
            onClick={() => setSelectedId(id)}
          >
            <strong>{PARK_LEADERS[id].name}</strong>
            <span>{PARK_LEADERS[id].role}</span>
          </button>
        ))}
      </div>
      <div className="park-leader-choices__detail" aria-live="polite">
        <strong>{leader.name}</strong> {leader.description}
        <p>첫 투자 · {firstInvestment[selectedId]}</p>
      </div>
      <div className="park-leader-choices__confirmation">
        <p>리더는 파크마다 한 번 정해요.</p>
        <button
          type="button"
          className="park-rides__action"
          disabled={choose.isPending}
          onClick={() => choose.mutate({ leaderId: selectedId }, { onSuccess: onChosen })}
        >
          {choose.isPending ? '선택 저장 중…' : `${leader.name} 선택`}
        </button>
      </div>
      <button className="park-rides__action" disabled={choose.isPending} onClick={onChosen}>
        나중에 선택 · 선택 전까지 특기 미적용
      </button>
      {choose.error && <p role="alert">{choose.error.message}</p>}
    </div>
  );
}
