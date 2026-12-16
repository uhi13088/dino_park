# 다이노파크 클레이 3D 제작 자료

이 폴더에는 파라사우롤로푸스와 초승달 만의 제작 원본과 게임에서 사용하는 모델이 있습니다.

## 내 파크에서 확인하기

**파크에 들어가면 초승달 만을 자동으로 불러옵니다.** 한 창구 정문과 기본 초원은 시작부터 보입니다. 파라사우롤로푸스는 전시한 뒤, Lv.1 관람대는 공사를 마친 뒤에 나타납니다. [실제 파크 화면](../../../handoff/2026-12-16-clay-3d/screens/live-park.png)과 [확대 화면](../../../handoff/2026-12-16-clay-3d/screens/live-gate.png)은 같은 Lv.2 저장에서 촬영했습니다.

- [파크 렌더러](../../../../apps/client/src/game/engine/ParkModels3D.ts)가 `001-Gate.glb`, `003-Grassland.glb`, `002-Viewing-Platform.glb`, `Para-Detail.glb`와 시작 위치의 `Seaside-Boardwalk.glb`를 사용합니다. 파라의 대기와 걷기는 실제 지도 이동을 따릅니다.
- [빌드 설정](../../../../apps/client/wildwoodAssets.ts)이 [Wildwood 시연](../../../proposals/crescent-bay-entrance/wildwood-3d.html)에서 지형과 식생, 부두, 배, 거리별 모델 정보를 추출합니다. 시연에 고정된 시설과 길, 메뉴는 제외합니다. 시연을 다시 내보내면 클라이언트도 다시 빌드하세요.
- 정문 위치, 관람길, 보유 필지, 울타리 편집과 여객선 운항은 게임 상태를 따릅니다. 울타리 원본을 수정하면 저장소 루트에서 `node docs/assets/source/clay-3d/facilities/fence/src/runtime.mjs`로 편집용 부품을 갱신하세요.
- 섬 전체 지도와 클레이 지형 밖의 넓은 화면에는 기존 지도를 사용합니다. 강화한 정문, 확장하거나 꾸민 초원, 다른 종과 시설은 해당 모델이 준비될 때까지 기존 모습으로 표시합니다. WebGL 2나 모델 로딩에 문제가 있으면 기존 지도로 계속 플레이할 수 있습니다. 지도 도구의 **3D 다시 시도**로 다시 불러올 수 있습니다.

| 작업 | 시작할 파일 | 용도 |
| --- | --- | --- |
| 파라의 몸과 동작 수정 | [Para-Master.blend](para/model/Para-Master.blend) | 뼈 34개와 동작 7개를 갖춘 편집 모델 |
| 파라의 대표 이미지 촬영 | [Para-Meadow.blend](para/model/Para-Meadow.blend) | 잔디 받침대와 조명을 포함한 장면 |
| 초승달 만의 배치 확인 | [Wildwood.blend](wildwood/model/Wildwood.blend) | 숲과 해안, 정문, 부두, 전시 시설을 포함한 정적 환경 |
| 정문·관람대·서식지·담장·길 수정 | [시설별 제작 안내](facilities/README.md) | 부품별 편집 모델과 생성 스크립트 |

## 시연을 다시 만들 때

1. `clay-3d` 폴더 전체를 복사합니다. 스크립트가 편집한 파일을 덮어쓸 수 있으므로 사본에서 작업합니다.
2. [파라 제작 안내](para/README.md)를 따라 동작을 수정하고 `para/model/Para-Detail.glb`를 내보냅니다. 초승달 만은 이 모델 하나에서 거리별 정밀도를 조절합니다. `Para-Field.glb`는 별도 경량 모델입니다.
3. [초승달 만 제작 안내](wildwood/README.md)를 따라 통합 시연을 만듭니다. `wildwood/input/src`에 해안과 시설의 기초 데이터가 들어 있습니다. 제작 스크립트가 이 데이터에서 웹 화면과 정적 환경 모델을 각각 생성합니다. 개별 Blender 파일에서 수정한 내용은 웹 화면에 자동으로 반영되지 않습니다.

기존 시연은 [숲과 해변](../../../proposals/crescent-bay-entrance/wildwood-3d.html)과 [정문과 선착장](../../../proposals/crescent-bay-entrance/shoreline-3d.html)에서 확인할 수 있습니다. HTML 파일을 내려받아 WebGL 2 지원 브라우저로 여세요.
