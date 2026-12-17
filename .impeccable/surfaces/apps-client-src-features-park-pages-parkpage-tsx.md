---
version: 1
slug: "apps-client-src-features-park-pages-parkpage-tsx"
primary_target: "apps/client/src/features/park/pages/ParkPage.tsx"
related_targets: ["route:/park","apps/client/src/features/park/components/ParkOperationsPanel.tsx","apps/client/src/features/park/components/ParkOperations.css","apps/client/src/features/park/components/ResourcePanel.tsx","apps/client/src/features/park/components/ResourcePanel.css","apps/client/src/game/engine/GameEngine.ts","apps/client/src/game/engine/ParkScenery.ts","apps/client/src/game/engine/IsometricGrid.ts","apps/client/src/game/logic/placement.ts","apps/client/src/hooks/useGameEngine.ts","apps/client/src/features/exploration/pages/ExplorationPage.tsx"]
---

# 파크 운영·첫 탐험 이후의 배치와 재투자

## Scope and visitor mode

Operate. 기존 공룡 배치·돌봄, 입구 연결, 개장, 첫 유료 입장과 관람대 건설에서 이어지는 승인된 로컬 확장이다. 플레이어는 첫 탐험에서 단서를 조사하고, 알을 부화·수령한 뒤 새 공룡을 배치하며, 입장료와 목재·석재를 다음 관람 환경에 재투자한다. 탐험 화면의 상세 흐름은 [첫 탐험 brief](apps-client-src-features-exploration-pages-explorationpage-tsx.md)가 소유한다.

기존 녹색 한국어 게임 셸, Pretendard·Nunito, 아이소메트릭 지도와 공룡·서식지·게이트 SVG를 이어 쓴다. 공통 정체성·토큰은 루트 DESIGN.md를 유지한다. 새로 추가한 이구아노돈·알·벌목장·채석장 SVG는 이 기능의 임시 자산이며, 셸의 기존 이모지 메뉴와 함께 전역 아트·아이콘 정책으로 승격하지 않는다.

## Audience and job

플레이어는 첫 화면에서 실제 운영 상태와 다음 액션을 읽는다. 단계 안내는 준비 조건 → 첫 손님 → 관람대 → 첫 탐험 → 부화·직접 수령 → 새 친구 배치 → 자원·관람대 확장으로 이어진다. 부화 대기 중 자원 시설을 준비하는 행동은 선택 사항으로 제안한다.

입장료·유료 입장객·누적 입장료, 정원·예상 입장·유지비는 API의 실제 상태를 읽는다. 관람대의 존재·레벨·상태·완료 시각과 정원 요약은 같은 `operations` 응답을 사용한다. 별도 건물 조회의 레벨을 운영 문구와 섞어, 확장 완료 뒤 예전 상태를 안내하지 않는다. 가격·목표 인원·경험치·건설·생산 시간·보상·정원 수치는 API와 공유 game-data가 소유하며 이 brief에는 복제하지 않는다.

## Structure and memorable interaction

- 공통 상단·하단 셸 사이에 작은 운영 패널 → 남은 높이의 지도 → 공룡·시설·자원 시설·격자·전체 보기 메뉴를 둔다. 운영 패널은 상태·개장/휴장 조작, 입장 지표, 현재 목표와 액션 하나, 운영 요약 순서다.
- 폭 600px 이하에서는 지표의 라벨과 값을 위아래로 놓고 패널 여백을 줄인다. 지도는 저장된 파크 크기를 최초 화면에 맞춘다. 전체 보기와 확대·축소 버튼은 최소 44px 조작 영역을 갖는다.
- 공룡 배치·입구 이동·시설 건설 중에는 운영 패널 대신 안내·현재 좌표·유효성·취소·확정을 보여준다. 새 공룡은 활성 상태의 호환 서식지 안에서 다른 공룡·시설과 겹치지 않는 빈칸을 먼저 추천하고 지도 카메라를 그곳으로 옮긴다. 추천은 저장이 아니며 서버 검증을 대신하지 않는다.
- 포인터로 지도 칸을 누르면 미리보기 대상만 바뀐다. native 확정 버튼 또는 지도에 포커스가 있을 때 Enter/Space로 저장하고, 취소/Escape는 저장하지 않는다. 방향키로도 칸을 옮긴다. 지도 준비와 해당 배치 대상의 초기 위치 준비가 끝나기 전에는 확정을 막고 준비 중임을 글자로 알린다. 저장 중 중복 확정·취소를 막는다.
- 현재 저장 크기의 바깥 울타리를 공룡 서식지 울타리와 구별한다. 입구 구간은 바깥 울타리에서 비우고 서버의 관람길에 연결한다. 기존 시설은 유지하며 기존 입구를 경계의 다른 유효 위치로 무료로 옮길 수 있다. 온보딩 목표는 기존 중앙 입구의 경계 연결을 우선 안내한다.
- 기본 자원 패널은 지도 안의 제한된 높이에서 열린다. 제목·설명·접근 가능한 이름이 있는 native 닫기 버튼은 스크롤 본문 밖에 두고, 재료함·생산 시설·확장 내용만 내부에서 스크롤한다. 넓은 화면의 구매 행은 재료·수량·구매 버튼을 나란히 놓고, 작은 화면에서는 구매 버튼을 다음 줄에 둔다. 조작 영역은 최소 44px이며 포커스 테두리를 유지한다.

## Content and states

공룡 미배치·돌봄 필요·입구 테두리 미연결·개장 가능·첫 손님 진행·관람대 골드 부족·건설 중·완공 확인·활성 관람대와 확장 상태를 현재 목표에 반영한다. 여기에 첫 조사 진행·알 수령 대기·부화 시작 대기·부화 중·새 친구 수령 대기·배치·완료를 연결한다. 부화한 공룡의 직접 수령은 서버의 도감 등록과 연결되고, 배치 전 보유 상태로 남는다. 개장 버튼의 부족 조건, 배치 유효성·준비 중·저장 중·실패·재시도는 글자로 전달한다.

자원 패널은 현재 보유량·보관 한도·단가와 구매 수량을 보여주며 구매 가능 여부를 실제 레벨·골드·보관 공간에 연결한다. 벌목장·채석장이 없으면 시설 배치, 건설 중이면 남은 시간, 가동 가능하면 API의 `recipe.maxLots` 범위의 회분 선택·작업비·생산 시작을 보여준다. 생산은 자동 반복하지 않는다. 완료된 생산품은 직접 수령해야 재료함에 들어오며 공간이 부족하면 보관 중인 생산품과 필요한 행동을 설명한다. 저장은 중복 실행을 막고 성공은 status, 실패는 alert로 알린다.

관람대 확장은 자원 응답의 부족 이유·비용·예상 결과와 연결한다. `UPGRADING` 중에는 기존 관람을 유지하고, 운영 패널은 확장 중과 완공 확인을 구분한다. 완료 뒤 안내는 같은 운영 스냅샷의 관람대 레벨과 정원을 읽는다. 서버의 `park-admission.logic.ts`가 확장 중 기존 레벨의 운영 지표를 공급한다.

게이트는 같은 SVG의 열린/닫힌 변형을 사용하며 operations.isOpen에 따라 텍스처와 개장/휴장 라벨을 함께 바꾼다. 기존 공룡과 서식지 자산의 비율·기준점을 유지한다. 관람대는 기존 자산 계열 안에서 표시한다.

서버가 공급한 관람길 위에서만 방문객을 연출한다. 서식지를 가로지르지 않는 연결 경로를 선택하고 개장 상태를 따른다. 지도 속 방문객은 관람 연출임을 화면에 표시한다. 이 연출은 유료 입장 집계·보상·골드를 만들지 않으며 줄인 동작 설정에서는 이동을 멈춘다.

제품·경제 규칙의 기존 권한 경로는 CLAUDE.md → docs/README.md → docs/current/game-design.md·balance.md·dna-and-collection.md·resources-and-production.md다. 실제 운영값은 API와 packages/shared, 카탈로그·탐험·생산 설정은 packages/game-data가 공급한다. 수치와 별도 보상 계산을 이 기록에 복제하지 않는다.

## Constraints and evidence

구현 근거는 primary/related source, `apps/client/src/api/queries/{index,resources}.ts`, `apps/server/src/modules/park/{park-operations.service,park-admission.logic}.ts`, `apps/server/src/modules/resources/resources.service.ts`, `apps/server/src/modules/exploration/first-expedition.service.ts`다. 이 문서화 작업은 소스 읽기와 기록 간 연결 확인만 수행했다. 브라우저·화면 캡처·테스트·빌드·검출기는 실행하지 않았다.

현재 로컬 확장의 검토용 증거 경로는 아래와 같다. 이전 `.impeccable/review/desktop.png`·`mobile.png`는 이번 확장의 완료 증거로 사용하지 않는다.

- `.impeccable/review/play04-placement-mobile.png` · `play04-placement-desktop.png`
- `.impeccable/review/play04-resources-mobile.png` · `play04-resources-desktop.png`
- `.impeccable/review/play04-park-mobile.png` · `play04-park-desktop.png`
- 탐험 전환: `.impeccable/review/play04-expedition-mobile.png` · `play04-expedition-desktop.png`

새 검토의 초기 판정은 fix였다. 같은 운영 스냅샷 사용, 포인터 미리보기 후 명시적 확정, 스크롤 밖 자원 닫기 조작이 현재 소스에 반영되어 있다. 이 brief 갱신은 누락된 로컬 확장 문서화에 해당한다. 상위 작업은 최종 소스·빌드·필수 게이트와 8장 재캡처를 완료하고 서버 106개·클라이언트 72개·브라우저 8개 통과를 보고했다. 운영 정원과 확장 완료 상태 일치, 자원 제목·닫기 유지, 포인터 미리보기 후 명시적 확정 확인도 상위 작업의 검증 기록이다. 이 문서화 작업이 해당 검증을 다시 실행한 것은 아니다. 두 차례의 화면 검토와 남은 휠 입력의 소스/실제 브라우저 검증 후 최종 판정은 ship이며, 지적 5개 모두 resolved다. 휠은 캔버스에만 연결되어 자원 본문의 스크롤이 지도 카메라를 바꾸지 않는다. 추가 화면 캡처는 수행하지 않았다.

후속 아트 교체·새 시설·경제 조정은 해당 기능의 별도 범위다. 새 전역 세계관·PRODUCT.md·컨셉 워크숍은 이 확장의 산출물이 아니다.
