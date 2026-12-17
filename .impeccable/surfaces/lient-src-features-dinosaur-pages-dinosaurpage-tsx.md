---
version: 1
slug: "lient-src-features-dinosaur-pages-dinosaurpage-tsx"
primary_target: "apps/client/src/features/dinosaur/pages/DinosaurPage.tsx"
related_targets: ["route:/dinosaur", "apps/client/src/features/dinosaur/pages/DinosaurCodex.css", "apps/client/src/features/dinosaur/components/CodexDetail.tsx", "apps/client/src/features/dinosaur/components/CodexArtwork.tsx"]
---

# 공룡 도감

## Scope and visitor mode

Operate / Read. 기존 파크 안에서 공룡을 찾고, 수집·보유 상태와 획득 방법·예정 레시피를 읽는 기능이다. 기존 시각 세계를 확장한 구현이며, 새 브랜드·전체 게임 재디자인·새 콘셉트 선택의 기록을 만들지 않는다. 시각 토큰과 공통 서체는 루트 DESIGN.md를 따른다.

## Audience and job

플레이어는 한국어·영문 이름 검색, 등급·수집 상태 선택, 계보 버튼으로 대상을 좁힌다. 카드에서 수집·현재 보유를 확인하고 상세에서 서식지·획득 경로와 필요한 원종·재료를 읽는다. API의 실제 공개 목록과 수집 기록이 요약·결과 수·상태를 공급한다.

## Structure and memorable interaction

- 넓은 화면: 수집 요약 → 검색·선택 필드 → 계보 → 독립적으로 스크롤되는 목록과 읽기 패널. 명시적 선택 전에는 첫 결과를 읽기 패널에 표시한다.
- 작은 화면: 같은 목록에서 선택하면 전체 읽기 영역으로 전환한다. 제목·필터·목록은 숨기고, 공통 상단·하단 셸과 목록 복귀 버튼은 유지한다.
- 기억할 동작: 명시적으로 다른 공룡 카드나 필요한 원종을 선택하면 상세 스크롤이 처음으로 돌아가고 공룡 이름에 포커스가 간다. 작은 화면의 목록 복귀·Escape는 직전에 선택했던 카드에 포커스를 되돌린다.
- 검색·필터·선택은 URL 파라미터로 보존한다. 필터 변경은 명시적 선택을 지우며, 부모 공룡 선택은 필터를 유지한 채 상세 대상을 바꾼다.

## Content and states

카드의 미수집 그림은 실루엣이다. 상세는 알려진 실제 이미지의 미리보기를 보여 주며, 이미지가 없는 종은 분류별 선 그림을 사용한다. 파라 룩스는 시작 공룡 SVG의 몸체·크기를 재사용하고 볏·무늬·색으로 구별한다. 실물 자산 목록은 public/assets/placeholders/README.md가 소유한다.

등급·계보·수집 상태는 텍스트로 표시하고 카드의 접근 가능한 설명에도 연결한다. 로딩, 실패와 재시도, 필터 결과 없음과 초기화, 알 수 없는 선택 항목을 각각 처리한다. 수집 요약과 현재 보유는 별도 의미를 유지한다.

상세의 레시피는 원종 탐색·보유 상태, 재료·최소 품질·수량 표, 예정 연구 안내다. 연구 실행은 개방되지 않았으며 미정 정보는 미정으로 남긴다. 규칙과 수치를 이 brief에 복제하지 않는다. 제품 권한은 CLAUDE.md → docs/README.md → docs/current/game-design.md·balance.md·dna-and-collection.md이며, 실제 표시값은 API와 공유 game-data에서 읽는다.

## Constraints and evidence

기존 게임 셸·메뉴·재화 표시를 유지한다. 도감은 모달이나 독립 앱으로 분리하지 않는다. 임시 아트와 기존 셸의 이모지는 최종 아트·아이콘 체계로 승격하지 않는다. 승인된 comp는 없으며 이번 범위에서 comp 선택은 요구되지 않았다.

구현 근거는 위 primary/related source와 components/layout/MainLayout.tsx·BottomNav.tsx·TopBar.tsx, index.css, tailwind.config.js다. 완료 화면은 .impeccable/review/desktop.png·desktop-recipe.png (1280×900), mobile.png·mobile-recipe.png·mobile-list.png (430×932)에 기록되어 있다. 이 brief는 화면·상호작용 기록이며 테스트 실행 기록을 대신하지 않는다.

미해결 시각·상호작용 결정 없음. 후속 종별 최종 아트와 연구 실행은 해당 기능의 별도 구현 범위다.
