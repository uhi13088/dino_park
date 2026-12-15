# 트리포 모델링 시트

## 클레이 건물 시트

기본 건물 51종과 마테오 전용 공룡 체험관의 디자인, 네 방향 시트와 트리포 입력 PNG를 두 묶음에서 확인할 수 있다.

| 묶음 | 수록 시설 |
| --- | --- |
| [001–025](buildings/001-025/README.md) | 정문, 초원·숲·육식 서식지, 익룡 돔, 해양관, 기본 생산·연구·편의 시설 등 25종 |
| [026–051 · S01](buildings/026-051/README.md) | 사막·화산·빙하 서식지, 관람 열차, 레스토랑, 발전소, 동물병원 등 기본 시설 26종과 공룡 체험관 1종 |

## 공룡 캐릭터 시트

[83종 검토 화면](012-083/index.html) · [001–010 캐릭터 시트](001-010/README.md) · [011–083 캐릭터 시트](012-083/README.md)

011 스테고사우루스와 041 티라노사우루스 렉스의 기존 시트를 포함한다. 새로 제작한 71종은 캐릭터 디자인 검토 단계다.

[세 종 한눈에 보기](overview.webp) · [트리포 업로드용 PNG 12장](dino-park-tripo-views.zip)

Tripo Studio의 **3D Workspace → Multi-view**에서 공룡 한 종을 고르고 아래 네 파일을 각각 해당 칸에 넣는다. 파일은 흰 배경의 1024×1024 PNG다. 개체의 왼쪽 옆모습에서는 주둥이가 화면 왼쪽을 향한다. [트리포 공식 입력 가이드](https://www.tripo3d.ai/product-doc/studio/model-generation/multi-view-to-3d)

| Front · 정면 | Left · 왼쪽 | Back · 후면 | Right · 오른쪽 |
| --- | --- | --- | --- |
| `01-front.png` | `02-left.png` | `03-back.png` | `04-right.png` |

| 공룡 | 제작 기준 | 캐릭터 시트 | ImageGen 제작 프롬프트 |
| --- | --- | --- | --- |
| 스테고사우루스 | [승인 원화](../stegosaurus-character-direction.webp) | [네 방향 보기](stegosaurus/sheet.png) | [프롬프트](stegosaurus/prompt.txt) |
| 파라사우롤로푸스 | [파크 대기 원화](../../../../apps/client/src/assets/images/dinosaurs/herbivore/parasaurolophus/idle-source.png) | [네 방향 보기](parasaurolophus/sheet.png) | [프롬프트](parasaurolophus/prompt.txt) |
| 티라노사우루스 | [파크 대기 원화](../../../../apps/client/src/assets/images/dinosaurs/carnivore/tyrannosaurus-rex/idle-source.png) | [네 방향 보기](tyrannosaurus-rex/sheet.png) | [프롬프트](tyrannosaurus-rex/prompt.txt) |

세 종 모두 기존 원화에서 보이지 않던 면을 추정해 그렸다. 3D 생성 후에는 스테고사우루스의 엇갈린 등판과 네 개의 꼬리 가시, 파라사우롤로푸스의 볏 아래 빈 공간, 티라노사우루스의 두 손가락과 몸통 사이의 틈을 회전해서 확인한다.
