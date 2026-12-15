# 다이노파크 클레이 건물 시트 026–051 · S01

사막·화산·빙하 서식지부터 관람 열차, 동물병원, 주차장까지 기본 시설 26종을 담았다. 앞 묶음과 합하면 건물 카탈로그의 기본형은 51종이다. 별도로 건설할 수 있는 마테오의 공룡 체험관은 S01로 수록했다. [앞 묶음 001–025](../001-025/README.md) · [게임 건물 목록](../../../../../../packages/game-data/src/buildings/index.ts)

[이번 건물 한눈에 보기](overview.webp) · [건물 시트 27장과 트리포용 PNG 108장](dino-park-clay-buildings-026-051-s01.zip)

## 트리포에 넣는 방법

압축을 풀고 `upload`에서 건물 하나를 고른다. 흰 배경의 1024×1024 PNG 네 장을 해당 방향에 한 장씩 넣는다. 왼쪽과 오른쪽은 건물 정면에 선 사람을 기준으로 한다. 왼쪽으로 돌아가 옆에서 본 시트에서는 정면 계단이 화면 오른쪽을 향한다. [트리포 다중 시점 입력 안내](https://www.tripo3d.ai/product-doc/studio/model-generation/multi-view-to-3d)

| Front · 정면 | Left · 왼쪽 | Back · 후면 | Right · 오른쪽 |
| --- | --- | --- | --- |
| `01-front.png` | `02-left.png` | `03-back.png` | `04-right.png` |

`sheets`의 비교 시트에는 클레이 디자인과 기존 게임 원화, 네 방향 입력 이미지가 담겨 있다. S01은 게임에서 관람 열차와 그림을 공유한다. 이번 시트에서는 체험관의 별도 외형으로 승하차 데크와 안장 보관대를 설계했다. [현재 게임 그림 연결](../../../../../../apps/client/src/game/parkArtwork.ts)

| 번호 | 건물 시트 | 분류 | 클레이 디자인 원본 | 제작 프롬프트 |
| --- | --- | --- | --- | --- |
| 026 | [사막 서식지](../habitat-desert/sheet.png) | 서식지 | [이미지](../habitat-desert/design.png) | [열기](../habitat-desert/prompt.txt) |
| 027 | [화산 서식지](../habitat-volcanic/sheet.png) | 서식지 | [이미지](../habitat-volcanic/design.png) | [열기](../habitat-volcanic/prompt.txt) |
| 028 | [빙하 서식지](../habitat-glacier/sheet.png) | 서식지 | [이미지](../habitat-glacier/design.png) | [열기](../habitat-glacier/prompt.txt) |
| 029 | [진화 연구소](../research-evolution-lab/sheet.png) | 연구 | [이미지](../research-evolution-lab/design.png) | [열기](../research-evolution-lab/prompt.txt) |
| 030 | [행동 연구소](../research-behavior-lab/sheet.png) | 연구 | [이미지](../research-behavior-lab/design.png) | [열기](../research-behavior-lab/prompt.txt) |
| 031 | [관람 열차](../visitor-tour-train/sheet.png) | 관람 | [이미지](../visitor-tour-train/design.png) | [열기](../visitor-tour-train/prompt.txt) |
| 032 | [수중 터널](../visitor-underwater-tunnel/sheet.png) | 관람 | [이미지](../visitor-underwater-tunnel/design.png) | [열기](../visitor-underwater-tunnel/prompt.txt) |
| 033 | [스카이워크](../visitor-skywalk/sheet.png) | 관람 | [이미지](../visitor-skywalk/design.png) | [열기](../visitor-skywalk/prompt.txt) |
| 034 | [포토존](../visitor-photo-zone/sheet.png) | 관람 | [이미지](../visitor-photo-zone/design.png) | [열기](../visitor-photo-zone/prompt.txt) |
| 035 | [푸드코트](../amenity-food-court/sheet.png) | 편의 | [이미지](../amenity-food-court/design.png) | [열기](../amenity-food-court/prompt.txt) |
| 036 | [화장실](../amenity-restroom/sheet.png) | 편의 | [이미지](../amenity-restroom/design.png) | [열기](../amenity-restroom/prompt.txt) |
| 037 | [음수대](../amenity-drinking-fountain/sheet.png) | 편의 | [이미지](../amenity-drinking-fountain/design.png) | [열기](../amenity-drinking-fountain/prompt.txt) |
| 038 | [벤치](../amenity-bench/sheet.png) | 편의 | [이미지](../amenity-bench/design.png) | [열기](../amenity-bench/prompt.txt) |
| 039 | [디노 카페](../amenity-dino-cafe/sheet.png) | 편의 | [이미지](../amenity-dino-cafe/design.png) | [열기](../amenity-dino-cafe/prompt.txt) |
| 040 | [디노 레스토랑](../amenity-dino-restaurant/sheet.png) | 편의 | [이미지](../amenity-dino-restaurant/design.png) | [열기](../amenity-dino-restaurant/prompt.txt) |
| 041 | [구급소](../amenity-first-aid/sheet.png) | 편의 | [이미지](../amenity-first-aid/design.png) | [열기](../amenity-first-aid/prompt.txt) |
| 042 | [물품보관소](../amenity-locker/sheet.png) | 편의 | [이미지](../amenity-locker/design.png) | [열기](../amenity-locker/prompt.txt) |
| 043 | [ATM](../amenity-atm/sheet.png) | 편의 | [이미지](../amenity-atm/design.png) | [열기](../amenity-atm/prompt.txt) |
| 044 | [육류 저장소](../production-meat-storage/sheet.png) | 생산·저장 | [이미지](../production-meat-storage/design.png) | [열기](../production-meat-storage/prompt.txt) |
| 045 | [어류 양식장](../production-fish-farm/sheet.png) | 생산·저장 | [이미지](../production-fish-farm/design.png) | [열기](../production-fish-farm/prompt.txt) |
| 046 | [발전소](../production-power-plant/sheet.png) | 생산·저장 | [이미지](../production-power-plant/design.png) | [열기](../production-power-plant/prompt.txt) |
| 047 | [저수지](../production-water-reservoir/sheet.png) | 생산·저장 | [이미지](../production-water-reservoir/design.png) | [열기](../production-water-reservoir/prompt.txt) |
| 048 | [관리사무소](../operation-admin-office/sheet.png) | 운영 | [이미지](../operation-admin-office/design.png) | [열기](../operation-admin-office/prompt.txt) |
| 049 | [동물병원](../operation-vet-hospital/sheet.png) | 운영 | [이미지](../operation-vet-hospital/design.png) | [열기](../operation-vet-hospital/prompt.txt) |
| 050 | [직원 숙소](../operation-staff-quarters/sheet.png) | 운영 | [이미지](../operation-staff-quarters/design.png) | [열기](../operation-staff-quarters/prompt.txt) |
| 051 | [주차장](../operation-parking-lot/sheet.png) | 운영 | [이미지](../operation-parking-lot/design.png) | [열기](../operation-parking-lot/prompt.txt) |
| S01 | [공룡 체험관](../visitor-dinosaur-ride/sheet.png) | 마테오 전용 | [이미지](../visitor-dinosaur-ride/design.png) | [열기](../visitor-dinosaur-ride/prompt.txt) |

각 시설의 측면과 뒷면은 정면에 보이는 구조를 바탕으로 설계했다. 수중 터널의 투명 재질, 스카이워크의 데크 아래 공간, 체험관의 승하차 통로는 3D 모델을 생성한 뒤 확인할 부분이다.
