# 001 파라사우롤로푸스 제작 원본

캐릭터와 동작을 수정할 때는 `model/Para-Master.blend`를 엽니다. 뼈 34개, 양발 IK, 보정 셰이프 키 6개, 동작 7개가 들어 있습니다. 프레임 범위와 조작법은 [조작 안내](조작%20안내.txt)에 있습니다.

| 파일 | 용도 |
| --- | --- |
| `model/Para-Meadow.blend` | Master에 잔디와 꽃, 촬영 구도를 더한 장면 |
| `model/Para-Detail.glb` | 3D 뷰어와 초승달 만 시연용 모델. 삼각형 42,260개 |
| `model/Para-Field.glb` | 별도 경량 모델. 삼각형 17,146개. 두 GLB의 뼈대와 동작은 동일 |
| `checks/base.glb` | 3D 뷰어에 공룡과 함께 넣는 잔디 받침대 |

두 Blender 파일은 보관용 사본에서 파일 탐색기에 남아 있던 사용자 홈 경로만 익명화했습니다.

## 다시 만들기

스크립트는 같은 이름의 파일을 덮어씁니다. 이 폴더를 복사한 뒤 **사본의 `src` 디렉터리**에서 실행하세요. 제작 환경은 Blender 5.2.3 LTS입니다. `B`에는 Blender 실행 파일의 경로를, `P`에는 의존성이 설치된 다이노파크 저장소의 절대 경로를 지정합니다.

- 기존 모델로 뷰어만 만들 때는 `sh pack-viewer.sh`를 실행합니다. `Para-Detail.glb`와 `base.glb`를 포함한 `../Para-Studio.html`이 생성됩니다.
- Master를 직접 수정했다면 필요한 출력에 따라 `sh operate.sh export detail`, `sh operate.sh export field`, `sh operate.sh grove meadow`를 실행합니다. 마지막 명령은 촬영 장면과 받침대를 함께 갱신합니다. 뷰어에는 다시 패키징한 뒤 반영됩니다.
- **`sh make.sh`는 Master를 처음부터 다시 만듭니다.** 직접 수정한 모델을 유지하려면 이 단계는 건너뜁니다.

전체 명령과 필요한 도구는 [재생성 안내](src/재생성%20안내.txt)에 있습니다. 시연 HTML, 영상, 렌더 이미지와 스프라이트는 생성 결과물이므로 이 폴더에서 제외했습니다.
