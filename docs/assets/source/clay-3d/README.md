# 다이노파크 클레이 3D 제작 자료

이 폴더에는 파라사우롤로푸스와 초승달 만의 제작 원본과 게임에서 사용하는 모델이 있습니다.

## 내 파크에서 확인하기

**파크에 들어가면 초승달 만을 자동으로 불러옵니다.** 한 창구 정문과 기본 초원은 시작부터 보입니다. 파라사우롤로푸스는 전시한 뒤, Lv.1 관람대는 공사를 마친 뒤에 나타납니다. [실제 파크 화면](../../../handoff/2026-12-16-clay-3d/screens/live-park.png)과 [확대 화면](../../../handoff/2026-12-16-clay-3d/screens/live-gate.png)은 같은 Lv.2 저장에서 촬영했습니다.

- [파크 렌더러](../../../../apps/client/src/game/engine/ParkModels3D.ts)가 `001-Gate.glb`, `003-Grassland.glb`, `002-Viewing-Platform.glb`, `Para-Detail.glb`와 시작 위치의 `Seaside-Boardwalk.glb`를 사용합니다. 파라의 대기와 걷기는 실제 지도 이동을 따릅니다.
- [빌드 설정](../../../../apps/client/wildwoodAssets.ts)이 [Wildwood 시연](../../../proposals/crescent-bay-entrance/wildwood-3d.html)에서 지형과 식생, 부두, 배, 거리별 모델 정보를 추출합니다. 시연에 고정된 시설과 길, 메뉴는 제외합니다. 시연을 다시 내보내면 클라이언트도 다시 빌드하세요.
- 정문 위치, 관람길, 보유 필지, 울타리 편집과 여객선 운항은 게임 상태를 따릅니다. 울타리 원본을 수정하면 저장소 루트에서 `node docs/assets/source/clay-3d/facilities/fence/src/runtime.mjs`로 편집용 부품을 갱신하세요.
- 한 손가락이나 마우스로 지도를 끌면 이동합니다. 두 손가락을 벌리거나 모으면 확대·축소하고, 비틀면 좌우로 회전합니다. 두 손가락을 함께 위로 밀면 위에서 내려다보고 아래로 당기면 지면에 가까워집니다.
- 마우스는 오른쪽 버튼이나 Shift를 누른 채 좌우로 끌어 회전하고 위아래로 끌어 시점을 기울입니다. 지도 회전 버튼은 한 번에 45°씩 돌립니다. 시점 기울이기 버튼으로도 각도를 바꿀 수 있습니다. 배치와 길 편집은 기본 방향에서 진행합니다.
- 초승달 만에서는 축소해도 같은 3D 지형이 이어집니다. 섬 전체 보기와 클레이 지형을 넘어선 확장 부지에서는 기존 지도를 사용합니다. 강화한 정문, 확장하거나 꾸민 초원, 다른 종과 시설은 해당 모델이 준비될 때까지 기존 모습으로 표시합니다. WebGL 2나 모델 로딩에 문제가 있으면 기존 지도로 계속 플레이할 수 있습니다. 지도 도구의 **3D 다시 시도**로 다시 불러올 수 있습니다.

| 작업 | 시작할 파일 | 용도 |
| --- | --- | --- |
| 파라의 몸과 동작 수정 | [Para-Master.blend](para/model/Para-Master.blend) | 뼈 34개와 동작 7개를 갖춘 편집 모델 |
| 파라의 대표 이미지 촬영 | [Para-Meadow.blend](para/model/Para-Meadow.blend) | 잔디 받침대와 조명을 포함한 장면 |
| 초승달 만의 배치 확인 | [Wildwood.blend](wildwood/model/Wildwood.blend) | 숲과 해안, 정문, 부두, 전시 시설을 포함한 정적 환경 |
| 정문·관람대·서식지·담장·길 수정 | [시설별 제작 안내](facilities/README.md) | 부품별 편집 모델과 생성 스크립트 |

## 실험 합성으로 태어난 새 종

부모 두 종과 성향, 결과 등급이 같으면 같은 계통이다. 첫 발견 시 계통 ID에 한국어 이름과 캐릭터 시트, 파크용 이미지를 저장한다. 환경 적응도와 능력치, 플레이어가 지은 개체 별명은 따로 보존한다. 기존 계통은 보유한 이미지와 이름을 유지한다.

게임 서버에 [스키마 변경](../../../../apps/server/prisma/patches/20261217_hybrid_artwork.sql)을 적용하고 Prisma 클라이언트를 갱신한다. 유료 생성을 운영할 서버에서만 `HYBRID_ART_PROVIDER=openai`와 `OPENAI_API_KEY`를 함께 설정한다. 키는 서버에서만 읽는다. 활성화하면 이미 대기 중인 성공 작업도 처리한다.

1. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)가 새 종 이름을 짓는다. 실존하는 도감 이름이나 다른 계통에 등록한 이름은 쓸 수 없다.
2. [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst)로 2048×2048 흰 배경의 클레이 시트를 만든다. 위쪽은 정면과 왼쪽, 아래쪽은 후면과 오른쪽이다. 이 시트를 참조해 파크용 투명 이미지도 만든다. 정상적인 첫 제작은 이름 1회, 이미지 2회 요청한다. 재시도 시 저장된 단계부터 이어간다.
3. 합성 결과 수령 뒤 도감에서 **네 방향 시트 보기**를 열어 뿔·날개·지느러미 수, 무늬와 비율이 일관적인지 확인한다. 자동 검사는 이미지 규격과 네 칸의 내용 유무를 확인한다. 모델링은 검수한 시트를 기준으로 Blender에서 진행한다.
4. GLB는 12 MiB 이하로 내보낸다. 메시와 텍스처를 내장하고 외부 파일을 참조하지 않는다. 내보낸 좌표계에서 정면은 +X, 위는 +Y다. 발 접지 기준과 몸 중심을 원점에 맞춘다. `Idle`과 `Walk` 동작을 포함한다. 비행종과 해양종은 체공·활공 또는 유영 동작을 같은 이름으로 구분한다. 실제 보행·비행·유영의 자연스러움은 수동으로 검수한다.

저장소 루트에서 아래 명령을 실행한다. `LINEAGE_ID`는 도감의 종 ID이고 `ASSET_DIR`은 작업용 디렉터리의 절대 경로다. 시트 추출과 최종 등록은 `DATABASE_URL`이 가리키는 게임 데이터베이스를 사용한다. `validate`는 로컬 파일만 읽는다.

```sh
corepack pnpm --filter @dino-park/server exec ts-node scripts/hybrid-model.ts export-sheet "$LINEAGE_ID" "$ASSET_DIR/$LINEAGE_ID.png"
corepack pnpm --filter @dino-park/server exec ts-node scripts/hybrid-model.ts validate "$ASSET_DIR/$LINEAGE_ID.glb"
```

시트와 대조한 최종 모델을 해당 계통에 한 번 등록한다. 기존 개체는 다음 조회부터 같은 모델을 사용한다. 모델을 불러오지 못하면 파크용 이미지를 유지한다.

```sh
corepack pnpm --filter @dino-park/server exec ts-node scripts/hybrid-model.ts install "$LINEAGE_ID" "$ASSET_DIR/$LINEAGE_ID.glb"
```

## 시연을 다시 만들 때

1. `clay-3d` 폴더 전체를 복사합니다. 스크립트가 편집한 파일을 덮어쓸 수 있으므로 사본에서 작업합니다.
2. [파라 제작 안내](para/README.md)를 따라 동작을 수정하고 `para/model/Para-Detail.glb`를 내보냅니다. 초승달 만은 이 모델 하나에서 거리별 정밀도를 조절합니다. `Para-Field.glb`는 별도 경량 모델입니다.
3. [초승달 만 제작 안내](wildwood/README.md)를 따라 통합 시연을 만듭니다. `wildwood/input/src`에 해안과 시설의 기초 데이터가 들어 있습니다. 제작 스크립트가 이 데이터에서 웹 화면과 정적 환경 모델을 각각 생성합니다. 개별 Blender 파일에서 수정한 내용은 웹 화면에 자동으로 반영되지 않습니다.

[초승달 만 최종 시연](../../../proposals/crescent-bay-entrance/wildwood-3d.html)에서 정문과 선착장, 숲과 해변을 함께 확인할 수 있습니다. HTML 파일을 내려받아 WebGL 2 지원 브라우저로 여세요.
