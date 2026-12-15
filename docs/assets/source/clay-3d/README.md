# 다이노파크 클레이 3D 제작 자료

이 폴더에는 파라사우롤로푸스와 초승달 만 시연을 수정하고 다시 만드는 데 쓰는 파일을 모았습니다. 실제 게임의 파크 화면은 기존 WebP 그래픽을 사용합니다.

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
