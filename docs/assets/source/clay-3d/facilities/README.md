# 초승달 만 시설 편집용 원본

개별 시설을 수정할 때는 아래 Blender 파일을 열고 복사본에 저장한다. 생성 스크립트는 기존 파일을 덮어쓸 수 있다. 여기서 편집한 결과는 게임이나 공원 장면에 자동으로 반영되지 않는다.

| 시설 | 편집할 파일 | 함께 보관한 자료 |
| --- | --- | --- |
| 001 정문 | [001-Gate.blend](gate/model/001-Gate.blend) | `gate/model/001-Gate.glb`와 `gate/src/gate.py` |
| 002 관람대와 003 초원 | [002-003-Meadow.blend](meadow/model/002-003-Meadow.blend) | `meadow/model`의 개별 GLB 2개와 `meadow/src/meadow.py` |
| 담장 | [fence.py](fence/src/fence.py) | `fence/src`에 기둥, 난간, 모서리, 끝단, 풀, 꽃의 메시(`.npz`)와 음영(`.npy`)을 보관했다. 담장 단독 Blender 파일은 없다. |
| 진입 데크와 관람길 | [Crescent-Paths.blend](boardwalk/model/Crescent-Paths.blend) | `boardwalk/model`의 해안 데크와 정원길, 직선·곡선·T자 부품을 조립한 파일이다. `Visitor-Path.glb`는 데크와 정원길을 합친 모델이다. |

## 재생성 범위

Blender 5.2에서 정문은 `BUILD=1`로 `gate.py`를 실행하면 모델과 메시를 저장한다. `meadow.py`는 관람대와 초원을 함께 저장하고, `fence.py`는 부품별 메시를 추출한다. `boardwalk/src/blend.py`는 보관한 GLB 5개를 읽어 길 편집 파일을 다시 만든다.

원래 공원에 배치하는 단계에는 Python 3과 NumPy, 이전 장면의 `src/bay.json`과 `src/world.bin`이 필요하다. 이전 장면 전체는 이 폴더에서 제외했다. 각 시설의 `src`를 기준으로 정문 `integrate.py`의 `M`은 Mobile, 담장 `install.py`의 `O`는 Workshop, 관람대·초원 `install.py`의 `F`는 Fence를 가리킨다. 길 `install.py`는 `PREV`로 Meadow의 동선을, `F`로 Fence의 풀과 꽃을 읽는다.

음영을 다시 계산하려면 정문·담장·초원 각 폴더의 `src/light.cpp`를 C++17로 컴파일해 같은 위치에 `light`로 둔다. 정문은 계산 결과를 저장할 `gate/checks`도 필요하다. 실행 파일은 포함하지 않았다.
