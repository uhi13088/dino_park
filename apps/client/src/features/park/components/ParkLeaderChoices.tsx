import { useState } from 'react';
import { PARK_LEADER_IDS, PARK_LEADERS, type ParkLeaderId } from '@dino-park/shared';
import { useSelectParkLeader } from '@/api/queries/parkRides';
import './ParkLeaderChoices.css';

export default function ParkLeaderChoices({ onRefresh }: { onRefresh: () => void }) {
  const [selectedId, setSelectedId] = useState<ParkLeaderId>('alex');
  const [confirming, setConfirming] = useState(false);
  const choose = useSelectParkLeader();
  const leader = PARK_LEADERS[selectedId];
  const candidates = confirming ? [selectedId] : PARK_LEADER_IDS;
  const saving = choose.isPending;
  const conflict = choose.error && 'status' in choose.error && choose.error.status === 409;

  return (
    <section className="leader-intro" aria-labelledby="leader-intro-title">
      <div className="leader-intro__spread" data-confirming={confirming}>
        {!confirming && (
          <div className="leader-intro__team">
            <h1 id="leader-intro-title">함께할 리더를 골라주세요</h1>
            <div className="leader-intro__roster" role="group" aria-label="리더 후보">
              {PARK_LEADER_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selectedId === id}
                  aria-label={`${PARK_LEADERS[id].name} · ${PARK_LEADERS[id].role}`}
                  onClick={() => setSelectedId(id)}
                >
                  <img src={`/assets/ui/park-hud/${id}.webp`} alt="" draggable={false} />
                  <strong>{PARK_LEADERS[id].name}</strong>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="leader-intro__profile" aria-live="polite" aria-atomic="true">
          {candidates.map((id) => (
            <div key={id} className="leader-intro__candidate" aria-hidden={id !== selectedId}>
              <div className="leader-intro__heading">
                <img src={`/assets/ui/park-hud/${id}.webp`} alt="" draggable={false} />
                <div>
                  <strong>{PARK_LEADERS[id].name}</strong>
                  <p>{PARK_LEADERS[id].role}</p>
                </div>
              </div>
              {!confirming && (
                <>
                  <p className="leader-intro__background">“{PARK_LEADERS[id].background}”</p>
                  <p className="leader-intro__benefit">
                    <strong>특기</strong> {PARK_LEADERS[id].description}
                  </p>
                </>
              )}
            </div>
          ))}
          {confirming && (
            <>
              <h1 id="leader-intro-title">이 리더로 시작할까요?</h1>
              <p>한 번 정한 리더는 바꿀 수 없어요. 누구를 골라도 모든 공룡을 만날 수 있어요.</p>
            </>
          )}
          {choose.error && (
            <p role="alert">
              {conflict
                ? '이미 리더가 정해졌어요. 저장된 파크를 확인하세요.'
                : '저장하지 못했어요. 다시 시도해 주세요.'}
            </p>
          )}
          {choose.isPaused && <p role="status">인터넷에 연결되면 선택을 저장해요.</p>}
          {confirming ? (
            <div className="leader-intro__buttons">
              {!conflict && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    choose.reset();
                    setConfirming(false);
                  }}
                >
                  다시 고르기
                </button>
              )}
              <button
                type="button"
                className="intro-action"
                disabled={saving}
                onClick={() => (conflict ? onRefresh() : choose.mutate({ leaderId: selectedId }))}
              >
                {conflict ? '파크 확인' : saving ? '저장 중…' : '이 리더로 시작'}
              </button>
            </div>
          ) : (
            <button type="button" className="intro-action" onClick={() => setConfirming(true)}>
              {leader.name} 선택
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
