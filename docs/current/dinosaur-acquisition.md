# 자연종 200종과 지정 합성 15종의 획득 경로

기본 도감은 자연종 200종·지정 하이브리드 12종·변종 3종을 합친 215종이다. [실험 합성으로 만든 새 계통](dna-and-collection.md#새-하이브리드-실험)은 개체를 처음 수령하면 별도로 등록한다.

[자연종 200종 탐험 도감](http://127.0.0.1:62175/ecosystem.html)에서 지역별 후보와 현재 조건에 따른 발견 확률을 확인한다. 자연종 68종은 알을 지정해서도 얻을 수 있다. 나머지 132종은 자유 조사로 찾는다. 장소별 파견 조건과 탐험가 훈련은 [탐험가 파견 지도](exploration-spots.md)에 정리했다.

[제작 시트 83종 획득표](dinosaur-acquisition-tables.md)는 지정 조사 대상 68종과 지정 합성 15종을 다룬다. 지정 알 목표는 [기존 51개 목표](followup-content-tables.md)와 아래 17개를 합친 수다. 변종의 부모·재료·가격·시간은 [DNA 기획](dna-and-collection.md), 연구 조건은 [연구 권한](research-effects.md), 부화 비용은 [희귀도별 알 비용](balance.md#173-자연종-알-회수와-부화), 배치 조건은 [전시 호환](buildings.md#83-호환-판정격리거대종)을 따른다.

## 1. 획득과 전시의 분리

지정 조사에서는 고른 종의 알 1개를, 자유 조사에서는 파견 당시 열린 후보 가운데 한 종의 알 1개를 귀환 보고서로 받는다. 알을 받으면 발견으로 표시하고 부화한 개체를 처음 수령하면 도감에 영구 등록한다. 방생해도 등록 기록은 남는다.

기존 42개 유전 원종 목표, 추가 부모4개, 시작 원종 재입수5개는 미션ID·권한·장소·준비비·판단 수·부화 밴드를 보존한다. 새17개는 같은 유전 연구의 완료 단계에 연결되는 **비육상 보완 명단**이며, 기존42명단의 `mission_bindings`나 누적 개수를 덮어쓰지 않는다. 연구는 총69개·239회이며 새 노드나 연구 비용·효과 수치를 추가하지 않는다.

해안과 깊은 바다에서 모두 찾을 수 있는 종의 알은 출발 스팟에 따라 비용이 달라진다. 깊은 바다에는 골드 준비비와 연료 5가 든다. 종별 실제 파견 스팟은 [지역 지도와 스팟 표](exploration-spots.md#공룡-발견-지역)에서 확인한다.

보완 목표의 유전 연구 완료는 해당 종 알 조사로만 연다. 익룡 사육·해양 생물 사육·거대종 사육이나 실제 돔·해양관·보안센터 완공을 알 회수·부화·배치 대기 보유의 추가 선행으로 붙이지 않는다. 필요한 전시 조건은 출발 전부터 안내하고, 실제 전시할 때 사육·거대종·호환 시설·안전점수·빈칸·관람 연결을 검사한다.

첫 부화·합성의 기존 예외와 정상 보유·도감·알·진행 작업·권한은 보존한다. 이번 명세가 기존 계정에 재청구하거나 같은 최초 보상을 다시 주는 근거가 되지 않는다.

## 2. 자연종17종의 보완 알 목표

아래 지정 조사 목표의 보상은 선택한 종의 알 1개다. 준비 골드·일반 부화 시간은 기존 희귀도 기준을 따른다. [탐험가 파견 지도](exploration-spots.md)에서 종의 스팟, 파견 시간과 연구 조건을 확인한다.

익룡 목표는 화석 계곡에서 이어지는 절벽 미니맵에 표시된다. 해양 목표는 원시 습지 수로에서 이어지는 해안과 깊은 바다 미니맵에 표시된다. 아래 표의 기존 소속 구역과 종별 연구 조건에 대응하는 스팟을 골라 파견한다.

<!-- acquisition:extra-natural-targets -->
| species | name | mission_id | required_research | area | scene |
| --- | --- | --- | --- | --- | --- |
| dimorphodon | 딤로포돈 | natural-target-dimorphodon | gene-common-carnivore:1 | fossil-valley | 절벽 낮은 둥지의 흔적 대조 |
| rhamphorhynchus | 람포린쿠스 | natural-target-rhamphorhynchus | gene-common-carnivore:2 | fossil-valley | 긴 꼬리 익룡 둥지의 기록 대조 |
| anurognathus | 아누로그나투스 | natural-target-anurognathus | gene-common-carnivore:3 | fossil-valley | 작은 익룡 은신처의 단서 대조 |
| pteranodon | 프테라노돈 | natural-target-pteranodon | gene-uncommon-carnivore:1 | fossil-valley | 절벽 관찰로의 볏 흔적 조사 |
| tapejara | 타페자라 | natural-target-tapejara | gene-uncommon-carnivore:2 | fossil-valley | 높은 볏 둥지의 형태 비교 |
| tupandactylus | 투판닥틸루스 | natural-target-tupandactylus | gene-uncommon-carnivore:2 | fossil-valley | 큰 볏 둥지의 교차 기록 비교 |
| dsungaripterus | 준가립테루스 | natural-target-dsungaripterus | gene-uncommon-carnivore:3 | fossil-valley | 해안 바위 둥지의 먹이 흔적 대조 |
| tropeognathus | 트로페오그나투스 | natural-target-tropeognathus | gene-rare-carnivore:2 | fossil-valley | 해안 절벽 끝 회수 경로 조사 |
| ichthyosaurus | 이크티오사우루스 | natural-target-ichthyosaurus | gene-common-carnivore:2 | primal-swamp | 해안 만의 유선형 흔적 조사 |
| nothosaurus | 노토사우루스 | natural-target-nothosaurus | gene-common-carnivore:3 | primal-swamp | 수로와 바위 사이 회수 지점 조사 |
| plesiosaurus | 플레시오사우루스 | natural-target-plesiosaurus | gene-uncommon-carnivore:1 | primal-swamp | 긴 목 해양종의 보존 알 조사 |
| kronosaurus | 크로노사우루스 | natural-target-kronosaurus | gene-uncommon-carnivore:2 | primal-swamp | 큰 턱 해양종의 보존 기록 대조 |
| elasmosaurus | 엘라스모사우루스 | natural-target-elasmosaurus | gene-uncommon-carnivore:3 | primal-swamp | 해안 만의 긴 목 흔적 대조 |
| mosasaurus | 모사사우루스 | natural-target-mosasaurus | gene-rare-carnivore:1 | primal-swamp | 해안 만 대형 포식자의 알 회수 |
| liopleurodon | 리오플레우로돈 | natural-target-liopleurodon | gene-rare-carnivore:2 | primal-swamp | 해안 만 바깥 보존 흔적 조사 |
| tylosaurus | 틸로사우루스 | natural-target-tylosaurus | gene-rare-carnivore:3 | primal-swamp | 수로 끝 대형 해양종의 기록 대조 |
| shonisaurus | 숀이사우루스 | natural-target-shonisaurus | gene-epic-natural:3 | primal-swamp | 깊은 만의 초대형 보존 알 조사 |
<!-- /acquisition:extra-natural-targets -->

일반 익룡·해양종도 유전 연구의 동일 희귀도 단계에 연결하며, 이 명단 때문에 기존 육상 목표나 사육 연구의 역할을 바꾸지 않는다. 숀이사우루스는 영웅 자연종이므로 영웅 원종 계통 조사3에 연결한다. 기존 케찰코아틀루스·하츠에곱테릭스의 추가 부모 목표는 중복 신설하지 않는다.

모사사우루스 목표는 희귀 육식 원종 조사1에서 열린다. 메가로돈 렉스의 부모는 이 목표의 모사사우루스, 기존 추가 부모 목표의 메갈로돈, 기존 원종 목표의 티라노사우루스 렉스로 모두 확보한다. 모사 목표를 열기 위해 메가로돈 렉스나 메갈로돈을 먼저 보유할 필요는 없다.

## 3. 시작 원종5종의 최초 획득과 재입수

첫 파라는 시작 개체, 나머지 네 종은 아래 최초 경로와 재입수 경로를 구분한다. 최초 보상은 정상 수령 이력과 기존 영구 도감·보유 이력을 확인해 중복 지급하지 않는다. 같은 계정에서 도감을 유지한 채 방생한 경우 최초 경로를 다시 열지 않고 해당 재입수 목표를 이용한다.

<!-- acquisition:starter-paths -->
| species | first_ref | first_gate | repeat_ref |
| --- | --- | --- | --- |
| parasaurolophus | initial-parasaurolophus | new_park_initial_grant | return-target-parasaurolophus |
| iguanodon | igua | first_platform_completed | return-target-iguanodon |
| triceratops | trike | chapter1_and_iguanodon_goal_completed | return-target-triceratops |
| stegosaurus | stego | chapter1_and_iguanodon_goal_completed | return-target-stegosaurus |
| velociraptor | first-target-velociraptor | safety_goal_completed | return-target-velociraptor |
<!-- /acquisition:starter-paths -->

파라의 시작 개체1마리 무료 지급은 기존 시작 이력을 사용한다. 이구아노돈의 `igua`, 트리케라의 `trike`, 스테고의 `stego`는 밸런스의 기존 초반 목표 행과 스토리 완료 조건을 그대로 참조한다. 첫 이구아노돈의 기본 부화 시간은 60초, 첫 트리케라톱스와 스테고사우루스는 각 1시간이다. 이네스는 자연종 부화 시간을 10% 줄여 각각 54초와 54분이 걸린다. 반복 부화 공정의 연구 효과가 있는 알은 연구 적용 후 남은 시간에서 10%를 줄인다. 최초 준비비를 반복 재입수 밴드로 올리거나 첫 부화에 수수료·새 연구를 붙이지 않는다.

### 첫 벨로시랩터 알 회수

`safety_goal_completed`는2장 안전 목표의 실제 완료 기록이다. 이 기록 뒤 탐험 화면에서 `first-target-velociraptor`를 선택할 수 있다. 기존 다섯 장소 중 화석 계곡의 숲 가장자리 조사로에서 흔적·둥지·회수 경로를 대조해 벨로시랩터 지정 알1개를 확정 수령한다. 준비비·판단 수·부화는 고급 자연종 밴드를 읽는다. 별도 XP·골드 보상은 추가하지 않는다.

이 최초 목표는 파크당 알1개를 한 번 수령하며, 알이 부화하기 전에는 같은 최초 보상을 재수령할 수 없다. 성공 미수령은 보존하고 출발·진행·수령의 중복은 같은 회차와 최초 수령 이력으로 막는다. 처음 받은 알은 기본 부화 자리로 수동 부화하고 실제 개체 수령·도감 등록 뒤 기존 `return-target-velociraptor`로 반복 확보한다. 이미 정상 개체를 보유했거나 영구 도감 등록 이력이 있는 계정에는 최초 알을 다시 지급하지 않는다. 기존에 시작한 정상 알·부화·원종 목표의 이력도 보존한다.

블루·델타·에코는 이야기 속 동료 개체이며 플레이어에게 무료3마리를 주는 경로가 아니다. 첫 벨로시랩터 획득이나 실제 전시를2장 안전 목표·첫 스테고케라톱스의 필수조건으로 만들지 않는다. 안전 목표를 먼저 마친 뒤 선택적으로 랩터를 얻을 수 있으므로 순환 선행이 없다.

## 4. 총수와 재수령 규칙

- 반복할 수 있는 지정 알 목표는 68개다. 첫 벨로시랩터 목표 `first-target-velociraptor`는 일회성이다. 첫 이구아노돈·트리케라톱스·스테고사우루스의 스토리 목표와 마찬가지로 별도 종으로 세지 않는다.
- 공룡 발견 스팟 40곳에서 자연종 200종을 자유 조사로 다시 찾을 수 있다. 한 종이 여러 스팟에 나오더라도 도감에서는 한 번만 센다. 초반 재입수 종은 등록 기록과 해당 종 개체·알·조사 보유 여부에 따라 후보에서 빠질 수 있다.
- 새 조사마다 준비비와 해당 연료를 낸다. 파견 예약도 결제 시점에 후보와 결과를 정한다. 연구를 마치거나 도감을 열어도 알을 지급하지 않는다.
- 지정 조사와 자유 조사에서 받은 같은 종의 알은 같은 부화 규칙을 따른다. 첫 부화·첫 지정 합성의 예외와 일반 합성의 부모 보존·실패 보호 규칙은 [DNA 기획](dna-and-collection.md)을 따른다.

## 5. 모델과 생성표

[자연종과 스팟 데이터](../../packages/game-data/src/expedition/ecosystem.generated.json)는 추가 자연종 132종과 자유 조사 40곳의 후보·단계·가중치를 담는다. [자유 조사 계산](../../packages/game-data/src/expedition/free-survey.ts)에서 기존 지정 조사와 종별 연구 조건을 연결해 파견 비용과 확률을 계산한다.

[획득 모델](../models/dinosaur_acquisition_model_v06.py)과 [렌더러](../models/render_dinosaur_acquisition_v06.py)는 제작 시트 83종의 지정 획득 경로만 표로 만든다. [체커](../models/check_dinosaur_acquisition_v06.py)의 검사 범위도 반복 알 목표 68개와 최초 랩터 목표, 지정 합성 15개와 부모 경로까지다. 생성표는 원천을 수정한 뒤 다시 생성한다.

## 변경 기록

- 2026-11-18: 자연종17개 보완 목표와 첫 벨로시랩터 지정 알 경로를 추가하고, 기존51개 반복 목표·기존13레시피·72기술252회 비용효과를 보존하면서83종 최초/반복 획득의 연결을 정리했다. 자연종 획득은 종 지정 알1개 확정 미션이며 기존 희귀도 밴드를 사용한다. 실제 게임 적용은 후속이다.

