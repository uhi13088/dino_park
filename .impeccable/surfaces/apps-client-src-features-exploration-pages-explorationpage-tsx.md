---
version: 1
slug: "apps-client-src-features-exploration-pages-explorationpage-tsx"
primary_target: "apps/client/src/features/exploration/pages/ExplorationPage.tsx"
related_targets: ["route:/exploration","apps/client/src/features/exploration/components/FirstExpeditionPanel.tsx","apps/client/src/features/exploration/pages/FirstExpedition.css","apps/client/src/features/park/pages/ParkPage.tsx","apps/client/src/features/park/components/ParkOperationsPanel.tsx","apps/client/src/hooks/useGameEngine.ts","apps/client/src/game/logic/placement.ts","apps/server/src/modules/exploration/first-expedition.service.ts"]
---

# 첫 탐험·알·새 친구

## Scope and visitor mode

Operate. 기존 파크와 셸 안에서 단서를 조사하고, 확정된 이구아노돈 알을 직접 가져와 부화·수령한 뒤 파크에 배치하는 로컬 확장이다. 공통 팔레트·서체·한국어 문체는 DESIGN.md를 유지하고, 파크의 재투자 흐름은 [파크 brief](apps-client-src-features-park-pages-parkpage-tsx.md)와 연결한다. 별도 세계관이나 전역 화면 규칙을 추가하지 않는다.

## Audience and job

첫 관람대를 준비한 플레이어가 발자국 → 먹이 흔적 → 둥지의 세 단서를 선택하며 진행한다. 각 단서에서는 조사할 흔적의 그림·이름·설명과 액션을 읽고, 잘못 고르면 피드백을 받아 다시 선택한다. 출발 조건·골드·에너지·보상·부화 시간·슬롯은 API와 공유 game-data를 읽으며 이 brief에 값으로 복제하지 않는다.

진행의 핵심은 조사 → 알 직접 수령 → 부화 명시적 시작 → 대기 → 부화한 공룡 직접 수령 → 도감 등록 → 파크 배치다. 첫 화면은 현재 단계와 가능한 다음 액션을 먼저 보여준다. 부화 대기 중에는 파크 운영 안내에서 선택적으로 자원 시설을 준비하도록 연결한다.

## Structure and memorable interaction

- 공통 셸 안에서 탐험 내용만 스크롤한다. 제목·현재 단계·다음 액션을 중심에 두고, 파크로 돌아가는 링크를 유지한다.
- 조사 중에는 발자국·먹이 흔적·둥지 진행을 `ol`과 현재 단계 의미로 표시한다. 현재 단서의 제목·진행 수·힌트·결과 피드백 뒤에 조사 선택 버튼을 놓는다. 넓은 화면에서는 세 선택을 가로로, 작은 화면에서는 그림과 설명이 붙은 세로 목록으로 놓는다.
- 단서·발견·부화 단계가 바뀌면 연결된 제목으로 포커스를 옮긴다. 선택은 native button, 복귀는 native link, 이전 기록은 native details/summary를 사용하며 포커스 경계와 최소 44px 조작 영역을 유지한다.
- 알과 공룡의 발견 화면은 같은 흰 면과 그림·설명·액션 구조를 사용한다. 임시 알·이구아노돈 SVG의 비율을 유지한다. 조사용 작은 SVG 기호는 선택의 내용을 돕는 장식이며 이름·설명이 의미를 제공한다.
- 파크 배치를 선택하면 기존 modal·side panel을 닫고 `/park`의 공통 배치 흐름으로 이동한다. 호환 서식지의 빈칸을 추천하고 지도에서 미리 본 뒤 명시적으로 확정한다. 포인터 선택은 저장하지 않으며 Enter/Space 확정, Escape 취소, 지도·추천 준비 전 확정 방지를 공유한다.

## Content and states

`locked`·`available`은 준비 조건과 출발 가능 여부를, `exploring`은 현재 단서와 피드백을, `reward`는 알 가져오기를 보여준다. `egg`에서는 빈 부화 자리와 시작 액션을 확인하고, `hatching`에서는 서버 완료 시각을 기준으로 남은 시간을 표시한다. `hatch_ready`에서는 직접 수령할 액션을 제시한다. `placement`는 아직 배치하지 않은 보유 공룡, `complete`는 배치를 마쳤거나 기존 수집 기록으로 안내를 마친 상태다.

직접 수령 시 서버가 공룡 보유와 도감 수집 기록을 등록한다. 진행·단서 선택·알·부화는 서버 상태로 이어지며, 이전 탐험과 부화 기록을 아래 별도 details에 보존한다. 확인할 이전 기록이 있으면 해당 영역을 열어 완료 확인·보상 수령·부화 시작·공룡 수령을 계속할 수 있게 한다. 새 안내를 위해 기존 기록을 덮어쓰지 않는다.

진행 중에는 중복 액션을 비활성화한다. 로딩은 status, 잘못 고른 흔적은 텍스트 피드백, 불러오기·저장 실패는 alert와 다시 확인을 제공한다. 줄인 동작 설정에서는 선택 면의 색 전환을 제거한다. 게임 수치·레시피·보상을 UI 기록에서 별도로 계산하지 않는다.

## Constraints and evidence

구현 근거는 primary/related source와 `apps/client/src/api/queries/index.ts`다. 원래 녹색 아이소메트릭 파크, 공룡·서식지·게이트와 공통 셸을 재사용했다. 추가된 이구아노돈·알 및 자원 시설 SVG는 기능 범위의 임시 자산이며 전역 일러스트 정책으로 확장하지 않는다.

검토용 증거 경로는 `.impeccable/review/play04-expedition-mobile.png`·`play04-expedition-desktop.png`이며, 연결된 파크 배치·자원·운영 증거는 파크 brief에 기록한다. 파일 존재와 소스 연결을 확인했으며, 이 문서화 작업에서는 화면을 열거나 캡처·테스트·빌드·검출기를 실행하지 않았다. 상위 작업이 최종 검증과 같은 경로의 8장 재캡처 완료를 보고했으며 자세한 검증 구분은 파크 brief·sidecar에 기록했다. 최종 검토 판정은 ship이며 지적 5개 모두 resolved다. 남은 휠 입력은 소스와 실제 브라우저 증거로 확인했고 추가 화면 캡처는 수행하지 않았다.
