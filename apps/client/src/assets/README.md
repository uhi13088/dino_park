# 파크 에셋과 제작 원본

새 작업은 [공통 아트 기준](../../../../docs/current/production-and-services.md#1-화면과-아트-방향)과 [초승달 만 최종 시연](../../../../docs/proposals/crescent-bay-entrance/wildwood-3d.html)을 참고한다. 게임의 기본 배율과 확대 화면에서 실루엣, 대비, 바닥 접점과 주변 시설의 겹침을 확인한다.

## 클레이 3D와 디자인 시트

[클레이 제작 원본과 모델](../../../../docs/assets/source/clay-3d/README.md)은 정문, 관람대, 기본 초원, 파라사우롤로푸스와 초승달 만 환경을 편집할 때 사용한다. [파크 3D 모델 로더](../game/engine/ParkModels3D.ts)가 파라의 모델과 동작을 불러온다. 전체 공룡·시설의 네 방향 시트는 [3D 제작 자료](../../../../docs/assets/reference/tripo/README.md)에 보관한다.

| 용도 | 제작 기준 | 게임에서 읽는 파일 |
| --- | --- | --- |
| 공룡 83종의 UI 이미지 | [공룡 캐릭터 시트](../../../../docs/assets/reference/tripo/README.md#공룡-캐릭터-시트) | [미리보기 폴더](../../../../docs/assets/reference/tripo/012-083/preview/)의 `<종 ID>.webp`를 `import.meta.glob`으로 읽는다. |
| 기본 시설 51개와 마테오 전용 체험관 | [건물 디자인 원본](../../../../docs/assets/reference/tripo/buildings/)의 `<시설 ID>/design.png` | [클레이 건물 이미지](images/clay-buildings/)의 `<시설 ID>-design.webp`를 [시설 이미지 등록 코드](../game/parkArtwork.ts)에서 연결한다. |

흰 배경의 공룡 미리보기는 메뉴와 도감에서만 쓴다. 플레이어가 개발한 하이브리드에 개별 원화가 있으면 해당 개체의 이미지 URL을 우선한다.

건물 이미지를 바꿀 때는 시설 ID를 유지하고 해당 디자인 원본에서 WebP를 다시 내보낸다. 예를 들어 [정문 디자인](../../../../docs/assets/reference/tripo/buildings/operation-entrance-gate/design.png)은 [정문 WebP](images/clay-buildings/operation-entrance-gate-design.webp)에 대응한다. 시설의 실제 점유 범위는 게임 데이터에서 정한다. 이미지가 없는 시설에는 다른 시설의 그림을 대신 쓰지 않는다.

시설은 배치·이동 화면에서 같은 이미지의 좌우 반전으로 두 방향을 표현한다. 새 시설 이미지는 가로 중앙을 기준으로 바닥 위치를 맞추고, 이름이나 표지 글자는 그림과 별도로 표시한다. 회전해도 시설이 차지하는 지도 칸은 그대로다.

## 탐험 지도와 파크 HUD

탐험의 전체 지도와 지역 10곳은 내장 ImageGen에서 만든 원경·지역 삽화를 사용한다. [탐험 지도 폴더](../../public/assets/exploration/maps/)의 `overworld.webp`와 지역 ID별 WebP를 읽는다. 지도 원화에는 지명과 스팟 표시를 넣지 않는다. 스팟과 지역 버튼은 게임 데이터 좌표에 표시하며 지도 원화와 독립적으로 조정한다.

알렉스 초상과 건설자·재화·도감·위인·운영·탐험 아이콘은 [파크 HUD용 WebP](../../public/assets/ui/park-hud)를 사용한다. 레벨·경험치·개장 상태·재화·수확량은 화면에서 실제 게임 상태와 합성한다.

## 셔틀버스

셔틀버스는 [앞모습](../../public/assets/vehicles/shuttle-front.webp)과 [뒷모습](../../public/assets/vehicles/shuttle-back.webp)을 160×144 투명 WebP로 사용한다. 지도에서는 노선 진행 방향에 맞춰 앞·뒤를 고르고 좌우로 반전한다. 플레이 화면의 따뜻한 빛과 2:1 투영을 참조해 내장 ImageGen으로 제작했다.

<details>
<summary>셔틀버스 제작 프롬프트</summary>

> Use case: stylized-concept. Generate one original production game prop sprite sheet containing two fully isolated exact views of the SAME compact nature reserve shuttle minibus for the original Dino Park isometric management game. Reference image is strictly to match the fixed 2:1 orthographic diamond view and warm 2.5D miniature lighting/material world, no other items from it. The sheet is wide, exactly two uncluttered cells side by side without separator; both complete minibus drawings with equal sprite scale and plentiful clear transparent margins, even the interiors of any space around wheels. LEFT: the bus front and one side visible, front on screen bottom-right, seen looking down in a fixed orthographic 2:1 diamond map with its axle orientations aligned to the grid. RIGHT: the same bus as seen from behind and the other side, rear on screen bottom-left (front points away towards upper right), same camera. Each bus uses muted ochre-yellow and an ivory raised curved roof, rusty bronze lower trim, simple dark large windows, four small dark tires, clearly distinguishable split windscreen in the front and a pair of tiny red rear lights on the back. Chunky charming machined shapes and realistic understated surface finish, slightly exaggerated proportions for easy reading at small size, warm sunlight from upper left, no black sketch outlines, no large reflections, no writing or logos. Rectangular side proportions of compact real 12-seat minibus. Match the intrinsic proportions and angle across both sprites. Transparent alpha around both, no UI, no people, no roadway, no terrain tile, no grid, soil, or baked drop shadow. The minibus objects only. Asset will be reduced in game to 40px at main isometric screen and flipped horizontally for the other two directions.

</details>

## 평원·해안·숲

[초승달 만 3D 지형](../game/engine/ClayTerrain.ts)과 [파크 외곽 표시](../game/engine/ParkExterior.ts)는 같은 파크 부지의 위치를 따른다. 지면, 해안, 식생과 여객선에 쓰는 개별 이미지는 다음과 같다.

| 게임 에셋 | 배포 해상도(px) | 지도 역할 |
| --- | ---: | --- |
| [평원](../../public/assets/environment/park-meadow.webp) | 512×512 | 부지와 바깥 평원에 이어지는 저대비 잔디결 |
| [해수면](../../public/assets/environment/coastal-water.webp) | 768×768 | 해안 아래에 반복되는 낮은 대비의 물결 |
| [연안](../../public/assets/environment/coastal-shore.webp) | 1024×256 | 모래·얕은 물·잔물결을 잇는 투명 해안 띠 |
| [활엽수](../../public/assets/environment/woodland-oak.webp) | 384×272 | 넓고 높낮이가 다른 수관과 뿌리 |
| [해안 소나무](../../public/assets/environment/woodland-pine.webp) | 384×266 | 바람에 기운 수관과 드러난 가지 |
| [암석 언덕](../../public/assets/environment/woodland-ridge.webp) | 576×171 | 뒤쪽 지역에서 눈에 띄는 낮은 암반층 |
| [내륙 암석](../../public/assets/environment/woodland-rocks.webp) | 384×229 | 암석 언덕과 숲 가장자리의 작은 바위 |
| [초원 연못](../../public/assets/environment/habitat-pond.webp) | 384×162 | 초원 꾸미기에서 한 칸에 놓는 낮은 연못 |
| [해안 암석](../../public/assets/environment/coastal-boulders.webp) | 384×121 | 물가에 닿는 낮고 둥근 바위 |
| [소형 여객선](../../public/assets/environment/crescent-ferry.webp) | 512×229 | 초승달 만 선착장 Lv.1~2의 단층 여객선 |
| [대형 여객선](../../public/assets/environment/crescent-ferry-large.webp) | 640×281 | 선착장 Lv.3 완공 뒤 운항하는 복층 여객선 |

초원 꾸미기는 활엽수와 내륙 암석을 다시 쓰고, 연못은 같은 시점과 조명으로 내장 ImageGen에서 제작한 투명 WebP를 읽는다. 설치 견적과 확정 상태를 같은 지도 에셋으로 표시한다.

내장 ImageGen에서 단층선과 복층선을 제작했다. 따뜻한 크림색 선실, 벽돌색 선체와 구릿빛 지붕, 좌상단 햇빛을 사용한다. 선수는 오른쪽 위를 향하고 선미는 왼쪽 아래에 둔다. 직교 2.5D 시점의 배만 투명 WebP로 저장하고 물결과 항로는 게임에서 그린다.

<details>
<summary>평원·해안·숲 제작 프롬프트</summary>

**평원**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type square seamless raster surface material, 1:1. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. continuous close-cropped sunlit park meadow grass rendered as a material for an isometric game ground, fine clustered blades appear only as low-contrast grain, soft irregular olive-gold sunlit and sage-green areas with slight earthy ochre variation, warm bright and natural, very subtle straw flecks, keep center and corners consistent, empty turf. Invisible wrap in both axes. Camera straight down, no props, no flowers, no meadows boundaries, no tracks, no grid, no distinct cast shadows, no paths, no textbook checker marks. Texture fills canvas edge to edge, no padding. Camera-independent playable quiet midtone with natural softness.

**해수면**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type square seamless raster surface material, 1:1. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. seamless continuous calm warm morning coastal water texture viewed nearly straight down from a high isometric management game camera, rich natural medium azure and desaturated muted cyan-blue, glassy small ripples made of sparse subdued softly lit irregular reflected strokes, fine quiet texture and very low directional contrast, occasional subtle shimmer but no white broken foam. No horizon, no shore, no land, no clouds, no boats, no repeated graphic highlights or big crashing waves. Water edge-to-edge, no margin. Invisible grid repeat in both directions.

**연안**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type very wide horizontal 4:1 continuous shore material strip. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. a single low, natural subtly winding strandline, aligned straight across y=50% from left to right for use as a repeating alpha ribbon. Thin warm pale cream sand and wet beige sand, subtle flecks of sand and tiny weathered limestone pebbles, sparse thin natural arcing foam just below the sand, faint very shallow blue water reflected beneath. The green grass transition at the UPPER edge fades naturally to fully transparent; faint water at the LOWER edge also gradually fades to fully transparent over at least 30% of total strip height. Both horizontal end profiles and their values and brush grain match for repeat. Dark wet line not harsh, no large objects, no large rocks, no trees, no terrain beyond the strip, genuine transparent top and bottom, not a frame or an island. Asset is material at same miniature game scale, subtle and bright.

**활엽수**

> Use case: stylized-concept. Deliverable: new original individual transparent 2.5D tree sprite for the Dino Park Tycoon isometric operating map. Use reference image 1 as a palette/modeling reference for a sculpted game tree, and reference image 2 as the approved park identity and 2:1 ground projection reference. Follow their restrained realism and gentle warmth. Output only the specified isolated tree, as a complete object. A single mature coastal broadleaf oak. Its strong trunk is completely visible on the lower third, warm gray-brown with irregular branches and only a few sculpted brown root fingers ending in empty alpha. Its naturally uneven, wind-formed crown has several flattened, irregular moss and muted olive foliage masses, close little leaves read as textured clusters, broad and elegant and asymmetrical. Quiet sunlit greens over shaded moss green, very restrained yellow; clear gaps between key arcing branches.
> Camera: fixed 2:1 downward orthographic dimetric park camera, about 26.6 degrees above the horizontal ground plane, almost no perspective distortion; see the top planes of the canopy and roots. Soft warm daylight from the upper left. True alpha transparent background and alpha between branches. One centered grounded tree, complete silhouette, generous empty fully transparent margin of at least 12% on all sides (including highest canopy and bottom tips of roots). Roots visibly touch the invisible same ground level. Broad readable silhouette at 85-130 px and finely sculpted cohesive detail at close viewing. Natural miniature modeled boughs, restrained texture, no overlarge repetitive leaves, no dark outline. No ground or grass patch, no pedestal, no external shadow across alpha, no rocks or shrubs, no objects other than the one complete tree, no local background, border, glow, logo or text.

**해안 소나무**

> Use case: stylized-concept. Deliverable: new original individual transparent 2.5D tree sprite for the Dino Park Tycoon isometric operating map. Use reference image 1 as a palette/modeling reference for a sculpted game tree, and reference image 2 as the approved park identity and 2:1 ground projection reference. Follow their restrained realism and gentle warmth. Output only the specified isolated tree, as a complete object. A single salt-wind-sculpted coastal pine. The tapering grounded trunk curves slightly, exposed bark and several open branches silhouetted below asymmetrical needle shelves. Slant broad stepped bundles in one direction but vary their heights and ends; readable irregular natural growth, deep muted greens in internal needles and subtle brighter olive variation on lit tops. Room for air through the major branching structure. One tree with subordinate branches, fit a temperate rocky coastal nature reserve.
> Camera: fixed 2:1 downward orthographic dimetric park camera, about 26.6 degrees above the horizontal ground plane, almost no perspective distortion; see the top planes of the canopy and roots. Soft warm daylight from the upper left. True alpha transparent background and alpha between branches. One centered grounded tree, complete silhouette, generous empty fully transparent margin of at least 12% on all sides (including highest canopy and bottom tips of roots). Roots visibly touch the invisible same ground level. Broad readable silhouette at 85-130 px and finely sculpted cohesive detail at close viewing. Natural miniature modeled boughs, restrained texture, no overlarge repetitive leaves, no dark outline. No ground or grass patch, no pedestal, no external shadow across alpha, no rocks or shrubs, no objects other than the one complete tree, no local background, border, glow, logo or text.

**암석 언덕**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type original wide shallow sculpted low ridge landmark sprite. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. one short broad natural eroded rocky escarpment outcrop, visible stone ledges and soft weathered beige-gray sandstone strata with rounded tops, occasional subdued dark sage moss/tufts in cracks, unequal heights, a lower sloping end and a larger center, anchors an area of rockier landscape at the far edge of a park. Warm sun on upper left, exaggerated legible big volumes and detail like a believable stylized 3D miniature not photography, orthographic 2:1 camera high oblique like visual reference. Roughly 3:1 width to height, genuine transparency all around, no plinth, no boxed dirt chunk, no cave signs, vegetation only small anchored tufts, shadow only within contact edges. All ends and tops visible with clear padding.

**내륙 암석**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type isolated original low rock-cluster sprite. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. three or four non-uniform low chalk-sandstone and warm gray limestone boulders in a loose compact cluster with one small moss-green crevice and sparse dry grass at foot, signs of erosion and striations that are modeled only on large facets; broad calm simplified volumes at tiny zoom, strong left upper daylight, darker cooler foot-facing planes. Do not copy the whole old outcrop, which is only a material hint. Warm modelled realistic-stylized park miniature. High orthographic 2:1 camera. No sandy ground patch or thick shadow beyond rock footprint, true alpha, no text or objects. Leave room on all edges.

**해안 암석**

> Use case: stylized-concept. Create one original finished video game environment asset for the original Dino Park islands, asset type isolated original rocky-shore sprite. The reference scene is our gameplay camera/light/style only. Use believable warm stylized miniature materials with broadly modeled shapes and gentle painterly texture, readable beside sandstone, oak and bronze buildings rather than a flat vector or hyper-real photograph. a relaxed flat line of four weather-rounded low shoreline rocks of different sizes, smooth softly faceted dark brown-gray granite with warm highlighted and slightly wet tide faces; one larger broad sloping boulder, little trailing rounded pebbles. Restrained desaturated green moss at highest creases, sit in close contact with shoreline in a high orthographic 2:1 camera. Use same warm upper-left sunlight and modelled believable 2.5D park aesthetic. Purely alpha outside the group, no grass slab, base plate, water, foam, buildings, people, text, drop shadows, or sand extending beyond the rocks. Around 10% clear padding.

</details>

### 예비 숲과 해안 에셋

- [나무 세 그루](../../public/assets/environment/forest-canopy.webp)와 [숲 가장자리](../../public/assets/environment/forest-edge.webp)를 내장 ImageGen으로 제작했다.
- 너비 384px의 투명 WebP이며, 파일에 바닥 그림자를 포함하지 않는다. 접지점은 가로 50%, 세로 94%다.

<details>
<summary>숲 제작 프롬프트</summary>

> Use case: stylized-concept. Produce 1 wide transparent PNG sprite sheet of two individual warm 2.5D low-poly-but-painterly miniature woodland clump assets for the original Dino Park isometric management game.
>
> Reference image 1 guides art direction, overhead 2:1 isometric viewpoint, rounded stylized forms, warm directional sunlight from the upper left, and visual contrast. Replace the subject entirely with only woodland props, no buildings, roads or dinosaurs.
>
> Composition: against fully transparent alpha canvas, exactly two objects well apart, each filling its own half of the image, with a large empty 16% transparent separator down the center, no edge cropping. Each clump has a broad horizontal silhouette about 1.35 times wider than its height. The left clump has three overlapping native subtropical broadleaf trees, two short slim warm-brown branching trunks and a taller rounded canopy. The right clump has two wide wind-rounded broadleaf trees at different heights, one visibly lower, and two tiny fern shrubs close to base softening the trunks. Big strong coach-shaped, layered leafy masses, with very restrained detail so the grouping reads at 65–100px game size. Clear medium apple green sunlit tops, moss-olive middle green and subdued dark sage underside. Tans for branches. Keep the clumps handsome and grounded, with slight asymmetry, recognizable leafy texture, smooth foliage forms and sculpted 3D volume. Elevated three-quarter camera looking down, orthographic 2:1 diamond projection, the visible tree contact points backed by the cutout. Keep only the trees and tiny adjacent leaves. No ground chunks, grass platforms, paving, baked cast shadows or ground matte. No border frame, sky, background filling, lettering, extra objects, disconnected floating leaves or transparent-edge haze. Render professionally as game-ready cutouts.

</details>

### 해안과 숲 하층 식생

왼쪽 아래 해안에는 바위와 얕은 물을 배치한다. 정문으로 이어지는 길은 해안 위쪽을 지난다. 숲 가장자리는 큰 나무와 낮은 하층 식생이 겹치게 배치한다.

[해안 암석](../../public/assets/environment/coastal-outcrop.webp)과 [숲 하층 식생](../../public/assets/environment/forest-understory.webp)은 내장 ImageGen으로 만든 투명 WebP다. 각각 384×193px, 384×229px로 내보냈다.

<details>
<summary>해안 암석과 하층 식생 제작 프롬프트</summary>

> COASTAL OUTCROP
> Use case: stylized-concept.
> Asset type: original transparent 2.5D coastal rock sprite for the Dino Park isometric park management game. This over-the-map decoration fits a small hilly island shoreline outside a fenced park. The supplied images guide the modelled miniature finish, restrained tree-green palette, warmer midtones, light, and fixed 2:1 top-down isometric camera. Generate a new isolated rocky outcrop only.
> Shape: one broad, low and naturally irregular joined cluster with an asymmetrical brown-gray volcanic outcrop, some flat fractured shelves descending into three small connected sloping rocks, and a slightly taller stone at one side. Visible upper planes, several cozy warm sandy edges with chamfered worn corners and rounded details. A limited scattering of muted moss, olive fern and little grass tufts in one or two crevices on the upper ledges. Darker warm brown cavity shadows stay inside stone recesses. Use broad volumes for excellent readability when downsized to roughly 115 image pixels. Clean carved painted miniature 3D volumes and slight granular stone texture, side-to-side asymmetry and natural shape. Sun from upper left, camera orthographic above at 26.6-degrees (2:1 map grid), framing wide landscape 3:2, entire silhouette centered within generous fully transparent margins. Alpha channel background, silhouette visible down to the bottom touchpoints. No external ground, no base plate, no ocean or water, no external shadows, no white backdrop, no character, no text, no buildings, no island landmass.
>
> FOREST UNDERSTORY
> Use case: stylized-concept.
> Asset type: original wide, low tropical forest-understory prop on true transparent background for the outdoor forest layer of the Dino Park 2.5D park management game. The supplied prop guides the approved isometric scale, sculpted forms and lighting. The second reference guides the island visual style. Generate a new isolated plant cluster only.
> Shape: one dense asymmetric coastal subtropical understory grouping composed of broadleaf ground shrubs, several strong wide individual curled fern fronds, two compact cycads and a modestly taller young canopy sapling toward one end. Leaves overlap with organic asymmetry and visibly tiered heights. Deep moss-green interior, fairly subdued medium emerald and olive greens that remain behind sunlit canopy sprites, tiny sage-green sun-facing highlights, a few visible warm ochre stems near the touchpoints. Forest-floor shape forms a wide horizontal silhouette over an implied plane, with no ground visible between plants. Elevated 2:1 overhead orthographic game camera, warm soft late-morning daylight from upper left, crisp painted 3D volume, broad readable leaf masses, no black stroke. Framing wide landscape 3:2 with fully transparent margins and the entire isolated grouping. Small scale asset meant to occupy 80–130 pixels in the game. Alpha background continues between leaf tips and into small silhouette gaps. No external shadows, no platform base, no scenery, no soil, no grassy patch, no freestanding decorative elements, no added rocks, no flowers, no dinosaurs, no signs or lettering.

</details>

## 추가 이미지의 권장 폴더

```
images/
├── clay-buildings/     # 시설 디자인 WebP
├── characters/         # 캐릭터
│   ├── great-figures/  # 위인 (darwin.png, curie.png...)
│   └── npcs/           # NPC
│
├── ui/                 # UI 요소
│   ├── icons/          # 아이콘 (gold.png, diamond.png...)
│   ├── buttons/        # 버튼
│   ├── panels/         # 패널/모달
│   ├── backgrounds/    # 배경
│   └── effects/        # 이펙트
│
├── environment/        # 환경
│   ├── tiles/          # 타일 (grass.png, water.png...)
│   ├── props/          # 소품 (tree.png, rock.png...)
│   └── weather/        # 날씨 효과
│
└── items/              # 아이템
    ├── eggs/           # 알 (common_egg.png...)
    ├── food/           # 먹이
    └── boosters/       # 부스터
```

## 사운드 (`sounds/`)

```
sounds/
├── bgm/                # 배경음악 (main_theme.mp3...)
└── sfx/                # 효과음
    ├── ui/             # UI 효과음 (click.mp3, popup.mp3...)
    ├── dinosaurs/      # 공룡 효과음 (roar.mp3, eat.mp3...)
    ├── buildings/      # 건물 효과음
    ├── environment/    # 환경 효과음
    └── events/         # 이벤트 효과음
```

## 추가 이미지의 파일명

- 위인 초상화는 `<figure_id>.png`로 저장한다.
- UI 아이콘은 `<name>.png`로 저장한다.

## 권장 사양

| 타입            | 크기              | 포맷       |
| --------------- | ----------------- | ---------- |
| 위인 초상화     | 128x128           | PNG (투명) |
| UI 아이콘       | 32x32 ~ 64x64     | PNG (투명) |
| 타일            | 64x64             | PNG        |
| BGM             | -                 | MP3/OGG    |
| SFX             | -                 | MP3/WAV    |
