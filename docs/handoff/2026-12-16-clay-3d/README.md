# 다이노파크 인수인계 · 001 파라와 초승달 만

> **본게임 통합 후 안내** · 아래 내용은 인수인계 당시의 기록입니다. 현재 초승달 만은 본게임에서 자동으로 열립니다. [현재 적용 범위와 실행 방법](../../assets/source/clay-3d/README.md#내-파크에서-확인하기) · [본게임 Lv.2](screens/live-park.png) · [같은 저장의 확대 화면](screens/live-gate.png)

2026년 12월 16일 KST 기준 · 대상 저장소 [uhi13088/dino_park](https://github.com/uhi13088/dino_park)

**이 세션에서 완성한 기준 화면은 [초승달 만 Wildwood 전경](../../proposals/crescent-bay-entrance/wildwood-3d.html#0)이다.** WebGL 2로 돌아가는 독립 시연이다. 실제 게임에서 이와 같은 풍경이 보이려면 환경과 동선의 연동이 더 필요하다. 게임에 이미 배치된 건물과 공룡, 보유 필지, 세이브, 메뉴 동작은 그대로 유지해야 한다.

| 이 세션의 통합 시연 | 12월 16일 후속 작업의 게임 화면 |
| --- | --- |
| ![Wildwood의 숲, 해안, 정문, 선착장과 전시 구역](screens/park.png) | ![실제 파크 맵에 네 모델을 표시한 화면](screens/game-four-models.png) |
| 고정된 시작 파크와 주변 환경을 함께 조형했다. | 기존 지도에 정문·관람대·초원·파라를 3D로 겹쳐 그린다. 오른쪽에 ‘2D’가 보이면 현재는 3D 모드다. |

**다음 세션의 출발점** — 먼저 위 두 화면을 비교하고 `git status -sb`를 확인한다. 이 세션에서 만든 장면은 이미 있으므로 환경을 처음부터 다시 조형할 필요가 없다. 나머지 공룡의 3D 제작은 사용자가 캐릭터 시트를 확인한 뒤 진행한다.

## 1. 작업 브랜치와 최종 커밋

| 구분 | 브랜치와 커밋 | 의미 |
| --- | --- | --- |
| 이 대화에서 직접 푸시한 백업 | [codex/dino-park-snapshot-20261215](https://github.com/uhi13088/dino_park/tree/codex/dino-park-snapshot-20261215) · [c1df4eb](https://github.com/uhi13088/dino_park/commit/c1df4eb17036720d6f4ddb961b55a7c46f5b2bfc) → [2e1fdd7](https://github.com/uhi13088/dino_park/commit/2e1fdd75b8be8456db4702bf541cb0d78d176137) | 게임·기획과 시트·시안·플레이북을 두 커밋으로 보존했다. 다른 세션의 변경을 포함해 1,494개 파일이다. 이 대화에서는 병합과 브랜치 삭제를 하지 않았다. |
| 같은 파일의 별도 커밋 | `codex/para-walk-preview`의 `1e532c5` → `fa4fc38` | `fa4fc38`과 `2e1fdd7`은 전체 Git 트리가 같다. 백업 브랜치를 다시 병합할 이유가 없다. |
| 현재 원격의 제작 원본 기준 | [main · dd70765](https://github.com/uhi13088/dino_park/commit/dd7076589a421314b422e689180ce68e0aedd109) · `origin/codex/para-walk-preview`도 동일 | 12월 16일 후속 커밋에 편집용 Blender·GLB·재생성 소스가 추가됐다. 다른 컴퓨터에서 시작하면 이 커밋 또는 이후 이력을 확인한다. |
| 현재 Mac의 작업 폴더 | `main` · HEAD `dd70765` 위의 미커밋 변경 | 후속 3D 전환 기능과 패키지 수정이 있다. 원격만 받으면 이 변경은 없다. 작업 중인 폴더에서 브랜치 전환, 초기화, 정리 전에 미커밋·미추적 파일을 확인한다. |

```sh
git status -sb --untracked-files=all
git log -3 --oneline
git ls-remote --heads origin main codex/para-walk-preview codex/dino-park-snapshot-20261215
git diff --stat
```

## 2. 실제 사용해야 하는 원본

저장소의 [클레이 3D 원본 폴더](../../assets/source/clay-3d/)를 기준으로 한다. 아래 링크는 이 문서에서 열 수 있는 상대 경로다.

| 작업 | 우선 열 파일 | 구분 |
| --- | --- | --- |
| 001 캐릭터 조형·리깅·동작 | [Para-Master.blend](../../assets/source/clay-3d/para/model/Para-Master.blend) · [조작 안내](../../assets/source/clay-3d/para/조작%20안내.txt) | 파라사우롤로푸스 `parasaurolophus`. 뼈 34개, 양발 IK, 보정 셰이프 키 6개. 015 사우롤로푸스 `saurolophus`는 별도 종이다. |
| 001 렌더·엔진 | [Para-Meadow.blend](../../assets/source/clay-3d/para/model/Para-Meadow.blend) · [Para-Detail.glb](../../assets/source/clay-3d/para/model/Para-Detail.glb) · [Para-Field.glb](../../assets/source/clay-3d/para/model/Para-Field.glb) | Meadow는 촬영용이다. Detail은 42,260삼각형, Field는 17,146삼각형이며 두 GLB 모두 동일한 7개 동작을 갖는다. |
| 초승달 만 시각 기준 | [wildwood-3d.html](../../proposals/crescent-bay-entrance/wildwood-3d.html#0) · [시연 소스](../../assets/source/clay-3d/wildwood/src/) | 수면, 파도, 배, 관람객, 공룡, 조명, 그림자, 카메라, HUD까지 포함한다. 확대나 드래그만으로 시점이 돌아가지 않는 조작도 여기서 확인한다. |
| 정적 환경 편집·배치 | [Wildwood.blend](../../assets/source/clay-3d/wildwood/model/Wildwood.blend) · [Wildwood.glb](../../assets/source/clay-3d/wildwood/model/Wildwood.glb) | GLB의 2,020개 노드가 39개 메시를 공유한다. 움직이는 요소와 수면 효과는 웹에서 추가한다. Blender 수정이 HTML에 자동 반영되지는 않는다. |
| 건물 001·002·003 | [정문](../../assets/source/clay-3d/facilities/gate/model/001-Gate.blend) · [관람대와 초원](../../assets/source/clay-3d/facilities/meadow/model/002-003-Meadow.blend) | 개별 내보내기 파일은 `001-Gate.glb`, `002-Viewing-Platform.glb`, `003-Grassland.glb`다. 건물과 공룡의 번호는 독립적이다. |
| 외곽 담장·길 | [fence.py](../../assets/source/clay-3d/facilities/fence/src/fence.py) · [Crescent-Paths.blend](../../assets/source/clay-3d/facilities/boardwalk/model/Crescent-Paths.blend) · [부품 안내](../../assets/source/clay-3d/facilities/README.md) | 담장은 스크립트와 메시 데이터로 보관했다. 외부는 해안 목재 데크, 내부는 밝은 정원길이다. 직선·곡선·T자 부품이 있다. |
| 캐릭터와 건물 시트 | [공룡 검토 화면](../../assets/reference/tripo/012-083/index.html) · [시트 목록](../../assets/reference/tripo/README.md) · [담장](../../assets/reference/tripo/environment/park-perimeter-fence/sheet.png) · [길](../../assets/reference/tripo/environment/park-visitor-path/sheet.png) | 공룡 83종은 기존 12종과 새 검토본 71종이다. 건물은 기본 51개와 S01 공룡 체험관이다. 각 폴더에 시트, 네 방향 PNG, 제작 기록이 있다. 시트 수와 3D 모델 수를 구별한다. |
| 제작팀 플레이북 | [소스·운영 안내](../../playbook/README.md) · [기획 기준](../../README.md) · [구현 기록](../../../TASK.md) | 현행 기획 24개를 포함한 문서 53개, 도감·강화 비용·연구·탐험·위인·에셋·구현 기록을 검색한다. `dist`는 다시 만들 수 있는 출력이다. |

**환경을 수정할 때**는 [Wildwood 제작 안내](../../assets/source/clay-3d/wildwood/README.md)를 먼저 본다. `wildwood/input/src/bay.json`과 `world.bin`은 해안·시설 배치 입력이다. `wildwood/src/` 아래 나무는 `nursery.py`, 돌·이끼는 `strata.py`, 식재·잔디 경계는 `plantings.py`, 음영은 `bake.py`, 물은 `water.js`, 장면은 `scene.js`, 카메라는 `controls.js`, 메뉴는 `hud.jsx`를 본다. 단일 GLB로 시연 전체가 재현되지는 않는다.

시연은 15가지 모델을 공유해 나무 197그루, 관목·꽃·풀 1,581개와 돌 218개를 배치한다. 기존 야자나무는 이 수에서 제외했다. 같은 종류를 묶어 그리고 화면 밖 개체를 제외하며, 줌에 따라 세 단계로 정밀도를 조절한다. 카메라가 멈추면 정적 배경의 색과 깊이를 재사용한다. [instancing.js](../../assets/source/clay-3d/wildwood/src/instancing.js), [cache.js](../../assets/source/clay-3d/wildwood/src/cache.js), [para-lod.cjs](../../assets/source/clay-3d/wildwood/src/para-lod.cjs)를 함께 확인한다.

## 3. 이전 버전과 보류한 방향

아래는 현재 제작 기준에서 제외한 버전과 비교 자료다. 실제 파일은 삭제하지 않았다.

- **초기 001** — `para-clay.html`, `001-Para-*`는 초기 결과다. 이후 버전인 `Para-01/Para-Studio.html`과 저장소의 `para/model`을 사용한다. 걷기와 네 걸음 전진을 구분하고 받침대 밖으로 이동량이 누적되지 않는지 확인한다.
- **초승달 만** — 초기 Bay·02 → Mobile → Workshop 정문 → Fence 담장 → Meadow 전시 → Path·Boardwalk 길 → [Shoreline 정문·선착장](../../proposals/crescent-bay-entrance/shoreline-3d.html) → **Wildwood 숲·해안** 순서다. Shoreline은 해변 세부 비교에 유용하다. 최종 전경은 Wildwood를 본다.
- **전체 섬** — [섬 개편 제안](../../proposals/island-renewal/README.md), `park.png`와 로컬 `Crescent-Island-3D/Crescent-Island.html`은 구조 검토 자료다. 섬 전체를 작은 공원 하나로 만드는 방향은 보류했다. **초승달 만의 20×20 시작 부지는 큰 섬의 일부**다. 탐험과 주변 필지 확장 공간을 남긴다. 전체 월드맵 설계는 [현행 기획](../../current/production-and-services.md)과 별도 논의를 따른다.
- **게임 합성 실험** — `Para-01-InGame/Park-3D-Optimized.html`은 중앙 한 마리의 3D 합성·그림자·거리별 모델 전환 실험이다. 1.22배에서 상세, 1.08배에서 경량으로 바꾸는 값과 5배 확대는 이 시연 사양이다. 본게임 전체에 동일하게 적용됐다고 판단하지 않는다.

위의 로컬 전용 경로는 이 Mac의 다음 폴더가 기준이다. 다른 환경에서는 Git에 보관된 원본부터 시작한다.

```sh
V="$HOME/.codex/visualizations/2026/12/13/01a26f4e-2b59-7643-b7dd-687ff7921908"
```

기존 001 단독 뷰어는 `$V/Para-01/Para-Studio.html`이다. 합성 실험의 소스와 수치는 `$V/Para-01-InGame/optimized/actor.ts`, `optimized/live.ts`, `Park-3D-Results.md`에 있다. 숲·해안 기준본은 `$V/Crescent-Bay-Wildwood/wildwood-3d.html`이며 저장소의 동명 파일과 SHA-256이 일치한다. 최초 시연 스크린샷과 수정 스크립트가 필요하면 같은 폴더의 `checks`와 `src`를 참고한다.

## 4. 실행 방법과 패키지 설정

### 장면만 확인하기

저장소 루트에서 실행한다. 시연 HTML은 WebGL 2 브라우저에서 단독으로 열 수 있다. DB, API, Blender가 필요 없다. 아래는 macOS 예시다.

```sh
open docs/proposals/crescent-bay-entrance/wildwood-3d.html
open docs/assets/reference/tripo/012-083/index.html
```

Wildwood는 기본적으로 서쪽 숲에서 시작한다. **메뉴 표시 → 내 파크** 또는 키보드 **1**로 전경을 본다. 아래 번호는 HTML을 열 때 URL 끝에 붙인다. 브라우저에서 파일을 이미 열었다면 메뉴나 단축키로 전환한다.

| 화면 | URL 끝 | 키보드 |
| --- | --- | --- |
| 파크 전경 / 파라 / 정문 / 선착장 | `#0` / `#1` / `#2` / `#3` | 1 / 2 / 3 / 4 |
| 바위 아치 / 서쪽 숲 / 해안 바위 | `#4` / `#5` / `#6` | 5 / 6 / 7 |
| 담장 / 관람대 / 서식지 | `#7` / `#8` / `#9` | 8 / 9 / 0 |
| 관람길 / 진입로 / 북쪽 숲 / 동쪽 풀밭 | `#10` / `#11` / `#12` / `#13` | P / B / 메뉴 / 메뉴 |

### 개발 환경과 본게임

- 저장소의 [package.json](../../../package.json)은 Node.js 20 이상과 **pnpm 9.0.0**을 지정한다. 이 Mac에서 확인한 Node.js는 24.15.0, 셸 기본 pnpm은 8.15.0이라 아래 명령에는 Corepack으로 버전을 명시했다. 새 설치는 루트에서 `corepack pnpm@9.0.0 install --frozen-lockfile`을 사용한다.
- React 18·Vite 5·PixiJS 8.15.0·Three.js 0.180.0을 사용한다. 서버는 NestJS·Prisma·PostgreSQL·Redis 구성이다. 최초 DB 설정과 기존 DB 패치는 [루트 실행 안내](../../../README.md#로컬-미리보기-실행)를 따른다. 기존 세이브가 있는 DB를 초기화하지 않는다.
- 현재 미커밋 작업에는 `apps/client/vite.config.ts`의 Three.js 로더·청크 설정, `packages/shared`와 `packages/game-data`의 패키지 내보내기·tsup 설정, `turbo.json`의 GLB 빌드 입력, 연구 효과 참조 수정도 있다. 렌더러 한 파일만 옮겨서 현재 작업과 동일하다고 판단하지 않는다.

```sh
# 의존성과 로컬 DB가 준비된 상태에서 저장소 루트에서 실행
corepack pnpm@9.0.0 --filter @dino-park/shared build
corepack pnpm@9.0.0 --filter @dino-park/game-data build
corepack pnpm@9.0.0 --filter @dino-park/server exec prisma generate

# 터미널 A
corepack pnpm@9.0.0 --filter @dino-park/server dev

# 터미널 B
corepack pnpm@9.0.0 --filter @dino-park/client dev --host 127.0.0.1
```

기본 주소는 [게임](http://127.0.0.1:3000/)과 [API 문서](http://localhost:4000/api/docs)다. 후속 작업 코드가 있는 환경에서는 파크 운영에서 파라를 먼저 배치하고 관리 패널을 닫은 후 지도 오른쪽 **3D**를 누른다. 관람대는 실제로 지은 뒤 보인다. `/park/3d-preview`는 스테고사우루스 별도 관람 화면이다.

### 뷰어·환경 재생성

아래는 저장소 루트에서 시작한다. **스크립트가 기존 모델과 출력을 덮어쓸 수 있으므로 사본을 사용한다.** 001 뷰어만 묶을 때는 Blender를 실행할 필요가 없다. Node.js, Python 3, 설치된 클라이언트 의존성과 `esbuild@0.27.2`가 필요하다.

```sh
export P="$PWD"
mkdir -p "$P/tmp"
WORK=$(mktemp -d "$P/tmp/clay-rebuild.XXXXXXXX")
cp -R "$P/docs/assets/source/clay-3d" "$WORK/clay-3d"
(cd "$WORK/clay-3d/para/src" && sh pack-viewer.sh)
open "$WORK/clay-3d/para/Para-Studio.html"
```

Blender 작업은 5.2.3 LTS 기준이다. `B`에 Blender 실행 파일의 실제 절대 경로를 설정한다. 환경 재생성은 추가로 NumPy, `meshoptimizer@0.22.0`, Playwright Chromium을 사용한다. `wildwood/src/python.sh`의 기본 Python 경로가 맞지 않으면 `BLENDER_PYTHON`에 NumPy가 설치된 Python 경로를 지정한다. 패키지 경로가 고정된 부분은 `para/src/pack-viewer.sh`, `wildwood/src/bundle.cjs`, `mesh.cjs`에서 확인한다.

```sh
# 위 사본의 Para-Master.blend를 직접 수정한 경우에만 GLB를 다시 내보낸다.
# B는 실제 실행 파일로 설정해 둔다.
export B
(cd "$WORK/clay-3d/para/src" && sh operate.sh export detail && sh operate.sh export field && sh pack-viewer.sh)

# 전체 초승달 만을 다시 제작할 때만 실행한다.
(cd "$WORK/clay-3d/wildwood" && sh src/rebuild.sh)
```

`para/src/make.sh`는 Master를 처음부터 생성하므로 직접 수정한 파일에 실행하지 않는다. 환경용 스크립트는 `wildwood/input/src`와 **Para-Detail.glb**를 사용해 `Crescent-Bay.html`, `wildwood-3d.html`, 정적 모델과 검사 결과를 생성한다. 개별 시설을 바꾼 뒤에는 [시설 제작 안내](../../assets/source/clay-3d/facilities/README.md)의 이전 단계 입력과 배치 절차를 확인한다.

### 제작팀 플레이북

`docs/playbook/dist`는 Git 제외 대상이다. 이 Mac의 12월 15일 출력은 이후 수정된 `great-figures.md`, `park-progression.md`와 차이가 있다. 최신 문서가 필요하면 아래처럼 다시 빌드한다. Python 3과 ImageMagick의 `magick`이 필요하다. `PARA_STUDIO`는 위에서 만든 001 뷰어를 포함할 때만 지정한다.

```sh
PARA_STUDIO="$WORK/clay-3d/para/Para-Studio.html" node docs/playbook/build.cjs
node docs/playbook/serve.cjs
# 다른 터미널에서 실행
node docs/playbook/check.cjs http://127.0.0.1:62175/
```

[플레이북](http://127.0.0.1:62175/)은 로컬 서버를 실행한 동안 열 수 있다. 빌드 후 `dist/index.html`을 직접 열 수도 있다. 검사 스크립트는 문서 주소에 `/#doc/…` 형식을 기대하므로 웹 주소를 명시한다. 파일로 열면 `index.html#doc/…`에서 검사 대기가 끝나지 않을 수 있다.

## 5. 본게임에 연결된 범위

| 구분 | 확인된 상태 |
| --- | --- |
| 원격 `dd70765` | 파크 지도는 기존 PixiJS·WebP 방식이다. 클레이 원본과 독립 시연을 보관했다. 이 커밋만으로 파크에 3D 전환 버튼이 생기지 않는다. |
| 로컬 후속 작업 | [ParkPage.tsx](../../../apps/client/src/features/park/pages/ParkPage.tsx)에서 2D/3D를 선택한다. [GameEngine.ts](../../../apps/client/src/game/engine/GameEngine.ts)가 세이브의 위치와 표시 대상을 결정한다. [ParkModels3D.ts](../../../apps/client/src/game/engine/ParkModels3D.ts)와 [disposeModel.ts](../../../apps/client/src/game/engine/disposeModel.ts)는 당시 미추적 파일이다. |
| 3D 대상 네 종류 | 창구 1개인 정문, Lv.1 관람대, 울타리 편집·강화와 이종 전시 조건에 걸리지 않는 기본 초원, 전시 중인 파라다. 파라는 `Para-Field.glb`의 `Idle`과 `Walk`를 쓴다. |
| 기존 표시 유지 | 지형·배경 숲·바위·외곽 담장·관람길·선착장·바다·배·손님과 미지원 시설 및 다른 공룡은 Wildwood의 3D 표현으로 전환되지 않았다. 지도 편집과 섬 전체 보기에서는 2D로 돌아간다. |
| 추가로 필요한 연결 | 실제 필지·해안·길·손님 좌표에 맞춘 환경, 수면과 선박, 조명·그림자, 모바일 최적화를 게임에서 통합 검증해야 한다. 001의 일곱 동작 전체와 자동 상세도 전환도 현재 본게임 범위 밖이다. |

**이어받을 때**는 기존 지도 좌표와 게임 조작을 유지하면서 외곽 풍경과 해안부터 대조한다. Wildwood에는 정문과 시설이 고정 배치돼 있다. 그 장면을 통째로 겹치면 실제 시설과 중복된다. 고정 환경과 플레이어가 배치하는 대상을 분리하고, `Wildwood.glb`에 들어 있지 않은 수면·파도·손님·공룡은 웹 소스의 동작을 참고한다. 독립 시연의 HUD와 확대용 시점은 연출 확인용이다. 실제 필지 구매와 세이브 반영은 게임의 기존 로직을 따른다.

## 6. 기준 화면과 검증 방법

| 확인할 부분 | 합격 기준 |
| --- | --- |
| [파라 단독 뷰어](screens/para.png) | 대기·걷기·달리기·인사·먹기·낮잠·네 걸음 전진이 모두 선택된다. `Walk`와 `Run`은 제자리다. `Walk_Forward`는 64프레임의 전진으로 다음 경계에서 +X 9.6에 닿는다. 반복 후 다른 동작으로 바꿔도 몸이 받침대 밖으로 계속 밀리지 않는다. 게임의 좌표 이동을 중복 적용하지 않는다. |
| [파크 전경](screens/park.png) · [서쪽 숲](screens/forest.png) | 내부는 밝고 건설 공간이 잘 읽히며, 외곽은 깊은 숲과 바위로 구분된다. 단순 드래그·휠·핀치에서 구도가 갑자기 바뀌지 않는다. 의도적으로 회전할 때만 각도가 바뀐다. |
| [정문 진입로](screens/gate.png) · [선착장](screens/dock.png) | 내부 길과 외부 목재 길의 차이, 잔디 턱, 이끼 바위, 넓은 잎과 풀, 조개·불가사리, 해안 거품, 부두, 배와 방문객의 연결을 확인한다. |
| [게임의 네 모델](screens/game-four-models.png) | 확대·축소, 3D → 섬 전체 → 내 파크 → 2D를 거쳐도 건물·공룡의 ID와 위치, 전시 상태가 유지된다. 모델 로딩 실패 시 2D에서 계속 조작하고 다시 시도할 수 있다. |
| 모바일 성능 | [Wildwood 측정 기록](../../assets/source/clay-3d/wildwood/README.md#모바일-렌더링)은 Mac Chromium의 390×844 모사 결과다. 전경 첫 화면의 그리기 호출은 105→46회, 정지 후 10회다. 일부 숲·해안 근경은 호출 수가 늘었다. 실제 스마트폰의 지속 프레임률, 발열, 배터리는 검증 전이다. |

**근거의 범위** — 위 Wildwood 네 장과 001 뷰어는 이번 인수인계 때 저장소의 HTML과 원본 사본에서 Chromium으로 다시 캡처했다. 001 뷰어 재패키징과 7개 동작 선택, 2개 공룡 GLB의 뼈·클립 수, 83종·52종의 시트와 네 방향 파일 및 프롬프트를 확인했다. 게임 화면은 후속 작업의 기존 `tmp/park-main-3d.Qpc0l2zM/built-four.png`를 복사했다. 당시 로그에는 클라이언트 300개, 3D E2E 2개 통과가 기록돼 있다. 이번 인수인계에서 게임 서버·DB를 구동하거나 Blender 전체 장면을 재생성하지 않았다.

후속 파일이 있는 이 Mac에서 [카메라 정렬 테스트](../../../apps/client/src/game/engine/ParkModels3D.test.ts) 3건을 이번에 다시 실행해 통과했다. [전환·복구 E2E](../../../e2e/park-3d.spec.ts)는 기존 실행 기록을 확인했다. 재실행하려면 [격리 DB 설정](../../../e2e/isolated-park.ts)에 따라 로컬 `dino_park_*_qa` DB를 `DINO_PARK_E2E_DATABASE_URL`에 지정하고 같은 DB를 사용하는 테스트 API의 포트를 `DINO_PARK_E2E_API_PORT`로 맞춘다. 기본 테스트 포트는 4400이다. DB가 설정되지 않으면 검사가 생략되므로 통과 수를 확인한다.

```sh
corepack pnpm@9.0.0 --filter @dino-park/client exec vitest run src/game/engine/ParkModels3D.test.ts
corepack pnpm@9.0.0 exec playwright test e2e/park-3d.spec.ts --project=chromium --workers=1
```

![001 캐릭터 뷰어와 동작 조절](screens/para.png)

| 정문과 해변 진입로 | 부두와 선착장 |
| --- | --- |
| ![정문과 해변](screens/gate.png) | ![선착장](screens/dock.png) |

![서쪽 숲의 식재, 이끼 바위, 모래 경계](screens/forest.png)
