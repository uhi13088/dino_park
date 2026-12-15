# 연구 스킬트리 이미지 · 기획0.6

[정본 연구트리](../../current/research-trees.md)의 기술 69개와 선행 관계 63개를 읽어 만든 구조도다. 카드에는 해당 기술의 최대 레벨과 첫 연구에 필요한 연구소 레벨이 적혀 있다. 실선은 공통 선행 연구를 뜻하고, 점선은 선행 연구의 레벨과 그 조건이 붙는 강화 단계를 함께 보여준다. 사육 구조도의 `Lv.1 → 2`는 해양 생물 사육을 Lv.2로 강화할 때 익룡 사육 Lv.1이 필요하다는 뜻이다.

연구별 비용과 시간은 [연구 비용표](../../current/research-cost-tables.md), 레벨별 효과와 해금은 [연구 효과표](../../current/research-effect-tables.md)에서 확인한다. 현재 계정의 완료·잠금 상태는 게임의 연구 화면에서 확인할 수 있다.

- [전체 PNG](research-tree-overview.png) · [전체 SVG](research-tree-overview.svg)
- [운영 확대](research-tree-ops.png)
- [사육 확대](research-tree-care.png)
- [탐험 확대](research-tree-exp.png)
- [유전 확대](research-tree-gene.png)

프로젝트루트에서 `node docs/models/render_research_tree_v06.cjs`로다시만든다. 기존 Playwright/Chromium으로 한글을 렌더링한다. 원천해시·노드/연결수·경계/문자넘침확인은 [렌더 기록](render-check.json)에있다. PNG/SVG를직접수정해기획의경쟁원천을만들지않는다. 공룡표시는기존파라SVG에셋을재사용했다.
