# 다이노파크 제작팀 웹 플레이북

플레이 방법과 콘텐츠 안내는 [웹 플레이 가이드](http://127.0.0.1:62175/#guide)에서 관리합니다. [빠른 찾기](http://127.0.0.1:62175/#guide/quick), [이름 색인](http://127.0.0.1:62175/#guide/index), 통합 검색으로 항목을 찾으세요. 웹북 첫 화면의 12개 장은 기존 인쇄본에서 옮긴 본문입니다. 이후 변경은 웹북 원고에 직접 반영합니다. 작업 기록은 본문과 분리합니다. 내부 자료가 포함되므로 제작팀 안에서 사용합니다.

[자연종 200종 탐험 도감](http://127.0.0.1:62175/ecosystem.html)은 탐험 본문과 섬 배치 시안에서 볼 수 있습니다. [탐험 데이터와 검증 방법](../proposals/ecosystem/README.md)을 참고하세요.

[Lv.25~50 리더별 혜택 비교](http://127.0.0.1:62175/park-levels.html)는 [파크 설계](http://127.0.0.1:62175/#guide/park-design)와 함께 관리합니다. [레벨별 원고](../proposals/leader-specialties/park-levels-25-50.md)와 게임의 기존 정책 칸·리더·미션에서 생성합니다.

## 열기

저장소 루트에서 다음 명령으로 변경 감지 서버를 실행합니다. 프로젝트에 지정된 pnpm 버전을 쓰기 위해 Corepack을 사용합니다.

```sh
corepack pnpm playbook
```

기본 주소는 http://127.0.0.1:62175/ 입니다. 다른 포트를 쓰려면 `PORT`를 지정합니다. 최초 실행 시 또는 원본이 변경되면 서버가 웹북을 다시 만듭니다. 열어 둔 브라우저도 새 판을 불러옵니다. 생성에 실패하면 마지막 정상판을 유지합니다. 터미널의 오류를 확인해 원본을 고치면 다시 시도합니다.

서버를 끈 상태에서는 마지막으로 생성한 `docs/playbook/dist/index.html`을 열어 검색과 열람을 할 수 있습니다. 직접 연 파일은 자동 갱신되지 않습니다. 북마크는 브라우저에 저장하며 복사한 주소는 같은 경로에 접근 가능한 환경에서 열립니다. 3D 시안은 WebGL 2가 필요합니다.

## 게임을 변경할 때

1. 게임 데이터와 `docs/current/`의 해당 기획 문서를 대조합니다. 변경한 기능의 이용 방법, 조건, 비용과 예시를 같은 작업에서 갱신합니다. 게임 코드 변경만으로 설명 문장이 자동으로 작성되지는 않습니다.
2. `guide/00.html`에서 빠른 찾기와 사용법을, `guide/01.html`부터 `guide/12.html`에서 각 장을 고칩니다. 이전 규칙은 본문에서 교체합니다. 변경 이력과 작업 메모는 `TASK.md`에 남깁니다.
3. 한 항목은 `<section id="고유ID">`와 `<h1>` 제목으로 시작합니다. ID는 영문, 숫자, 하이픈, 밑줄을 씁니다. 북마크가 깨지지 않도록 기존 ID를 유지합니다. 세부 위치는 `<span id="..." class="guide-anchor"></span>`으로 표시합니다. 링크는 `#guide/ID` 형식입니다. 새 이름은 `guide/index.html`에 넣고 필요한 경우 각 장의 목차도 수정합니다.
4. 표는 아래 원본에서 수정합니다. 원본 저장 시 자동으로 생성되는 표 외에 본문의 사례와 해설도 새 수치에 맞는지 확인합니다. 새 항목을 추가하면 수록 개수와 검사 기준을 확인합니다.
5. 아래 명령으로 생성과 검증을 마친 뒤 변경한 본문과 연결된 도감을 실제로 열어 봅니다. 원본이 수정되는 동안 빌드가 중단되면 저장을 마친 뒤 다시 실행합니다.

```sh
corepack pnpm playbook:build
corepack pnpm playbook:check
```

서버 화면도 확인하려면 `corepack pnpm playbook:check http://127.0.0.1:62175/`를 실행합니다. 기존 워크스페이스 의존성, Node.js, Python 3, ImageMagick, Playwright의 Chromium을 사용합니다. pnpm 버전이 프로젝트와 맞으면 `pnpm playbook`, `pnpm playbook:build`, `pnpm playbook:check`를 쓸 수 있습니다.

## 자동으로 생성하는 표와 도감

- [새 지점](http://127.0.0.1:62175/#guide/park-branch)의 `{{branch:prices}}`는 섬 지도와 게임의 공통 경로·차량 정보로 층층 암릉 7의 예시 비용과 시간을 계산합니다. [부지와 도로 체험](http://127.0.0.1:62175/island-plan.html#branch)은 실제 골드와 저장에 영향을 주지 않습니다. 사용법과 테스트는 [섬 배치 시안](../proposals/island-masterplan/README.md)에서 확인합니다.

- `{{research:ops-entry}}` 형식으로 연구 ID를 연결합니다. 연구 단계, 선행 조건, 시간, 비용, GP와 효과는 게임의 연구 데이터 및 단계별 판정에서 가져옵니다.
- `{{leaders:start}}`로 [시작 리더 표](http://127.0.0.1:62175/#guide/gb_0030cf4b1259c8a6ab2170a69a)를 생성합니다. [리더 도감](http://127.0.0.1:62175/#leaders)도 같은 자료를 씁니다. 게임의 `PARK_LEADERS`에서 이름과 직함을 확인하고 자기소개(`background`)를 가져옵니다. 성향과 특기는 `docs/current/production-direction.md`에서 관리합니다. 도감 초상화는 게임의 `apps/client/public/assets/ui/park-hud/{리더 ID}.webp`를 사용합니다.
- `{{recruit:GF-004}}`와 `{{figure:GF-004}}`는 위인 영입 조건과 레벨별 표를 표시합니다. 게임의 위인 데이터, 분야별 GP와 시설 지원 규칙, `guide/figures.json`의 인물 소개를 함께 사용합니다.
- `{{building:gate:1:25}}`는 첫 단계부터 마지막 단계까지의 강화표입니다. `levels.py`가 `docs/models/`의 시설 모델을 읽습니다. 후속 설계 수치까지 포함하므로 실제 강화 가능 단계는 시설별 안내를 확인합니다.
- [사료 공장](http://127.0.0.1:62175/#guide/gb_a31344c0df0c4ff7cabca80755) 생산 주기와 보관량은 `docs/current/balance.md`의 `plan:feed-output`에서 관리합니다. 표나 단계별 공사비를 수정하면 `python3 docs/models/render_feed_factory.py --write`로 게임 데이터를 갱신하고 game-data를 빌드합니다. `python3 docs/models/check_building_progression_v06.py --write`가 게임의 25단계를 대조하고 강화표를 갱신합니다.
- `{{operations:arrivals}}`, `{{operations:revenue}}`, `{{operations:gates}}`는 `docs/current/operation-balance.md`의 입장 속도, 하루 수입, 정문 강화 비교표를 사용합니다.
- [클레이 3D 적용 범위](http://127.0.0.1:62175/#doc/clay-3d)에서 실제 파크 화면 두 장과 제작 원본 안내를 확인할 수 있습니다. 시설·파라·초승달 만의 제작 안내와 실제 화면도 변경 감지 대상입니다.
- 공룡 도감은 게임 ID에 획득 경로, 사육표, 제작 시트를 연결합니다. 탐험 지도는 탐험 스팟 문서와 게임 데이터의 파견 목표를 사용합니다. 파라사우롤로푸스의 3D 뷰어는 클레이 제작 원본에서 함께 빌드합니다.
- 제작 자료에는 `docs/current/`의 현행 문서를 연결합니다. 구현 현황은 `TASK.md`의 체크 표시로 집계합니다. 완료 기록만으로 출시 여부나 테스트 결과를 판단할 수 없습니다.

## 지도와 시트 교체

[파크 지도](http://127.0.0.1:62175/#guide/maps)에는 현재 게임을 촬영한 `guide/crescent-bay.png`와 섬 전체 보기의 `apps/client/public/assets/environment/park-island-terrain.webp`를 사용합니다. 탐험 지도는 게임의 `apps/client/public/assets/exploration/maps/`에서 가져옵니다. 교체할 때는 기존 경로에 최신 파일만 두고 웹북의 본문, 확대 보기와 미리보기를 확인합니다.

공룡과 건물의 제작 기준은 [디자인 시트](../assets/reference/tripo/README.md)입니다. 게임에 표시할 건물 이미지를 바꿀 때는 `node apps/client/scripts/pack-clay-buildings.mjs`로 다시 생성합니다. [게임 에셋 목록](../../apps/client/src/assets/README.md)에서 파일 연결을 확인하세요.

## 관리 범위

`dist/`는 생성 결과입니다. 직접 수정하지 않습니다. 서버는 로컬에서만 동작하며 게임과 저장 데이터, 공개 배포에는 영향을 주지 않습니다. 기존 인쇄본은 보관하며 사용자가 별도로 요청할 때 웹북 기준으로 재구성합니다. 웹북 생성과 검증에 인쇄본이나 인쇄 도구는 필요하지 않습니다.
