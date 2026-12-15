action('Idle',1)
sc.camera=hero;sc.render.resolution_x=1440;sc.render.resolution_y=1152;sc.cycles.samples=32
sc.render.filepath='//renders/para_'
sc.name='001   /   Parasaurolophus'
sc.render.fps=24
# Keep controls visible in the animation workspace, clean shaded preview in Layout
active(rig)
for ob in deforms:
 if len(ob.data.color_attributes)==0:
  c=ob.data.materials[0].diffuse_color
  tint(ob,np.tile(np.array(c)[:3],(len(ob.data.vertices),1)))
 ob.hide_select=True
for ob in studio.objects:
 ob.hide_set(True);ob.hide_select=True
for screen in bpy.data.screens:
 for area in screen.areas:
  if area.type=='VIEW_3D':
   spc=area.spaces.active;rg=spc.region_3d
   rg.view_rotation=hero.rotation_euler.to_quaternion()
   rg.view_perspective='ORTHO';rg.view_location=Vector((-.22,0,3.72));rg.view_distance=11.9
   spc.shading.type='SOLID';spc.shading.color_type='VERTEX'
   spc.shading.light='STUDIO';spc.shading.studio_light='paint.sl'
   spc.shading.show_cavity=True;spc.shading.cavity_type='WORLD';spc.shading.curvature_ridge_factor=.36;spc.shading.curvature_valley_factor=.7
   spc.overlay.show_floor=False;spc.overlay.show_axis_x=False;spc.overlay.show_axis_y=False
   spc.overlay.show_relationship_lines=False;spc.overlay.show_outline_selected=False
   if screen.name.startswith('Layout'):spc.overlay.show_overlays=False
  if area.type=='DOPESHEET_EDITOR' and (screen.name.startswith('Layout') or screen.name.startswith('Animation')):
   area.spaces.active.mode='ACTION'
   area.spaces.active.dopesheet.show_only_selected=False
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.select_all(action='DESELECT')
data.bones.active=data.bones['Head']
for n in actions:actions[n].use_fake_user=True
# Preserve action lengths in the file.
guide="""다이노파크   /   001   파라사우롤로푸스
Blender 5.2    ·    24 fps    ·    +X 방향으로 이동

동작 보기
Space로 재생하거나 멈춥니다. 하단 Action Editor의 액션 목록에서 선택하세요.
Idle         1–72    숨쉬기, 눈 깜박임, 고개 돌리기
Walk         1–32    제자리에서 두 발을 한 번씩 내딛는 반복 걸음
Walk_Forward 1–64    앞으로 네 걸음 이동. 65번 프레임에서 9.6 단위 도달
Run          1–20    달리기
Graze        1–96    목을 뻗어 먹고 씹기
Nap          1–120   웅크리고 눈을 감았다 일어나기
Greet        1–80    이쪽을 돌아보며 앞발로 인사하기
각 동작의 마지막 키는 다음 주기의 첫 자세에 해당합니다.
동작을 바꾼 뒤 반복 범위는 위 숫자에 맞춥니다.
전진 동작은 모델과 함께 시점을 옮기거나 축소해서 확인하세요.
카메라 01–05는 제자리 동작용입니다. F12는 현재 카메라로 렌더합니다.

직접 조작하기
Layout에선 표면만 보입니다. 3D 뷰에 마우스를 두고 Shift+Alt+Z로
오버레이를 켜면 Pose Mode의 조절선이 나타납니다. Mac에선 Alt가 Option입니다.
머리, 목, 척추, 팔, 손, 꼬리 4마디는 R로 회전합니다. 예를 들어 Head를
선택하고 R Z를 누르면 좌우로 돌고, R Y는 위아래를 향합니다.
Root는 전신 이동, Hips는 골반입니다. G Z로 골반 높이를 바꿔도 두 발이
닿는 범위에서는 바닥을 짚습니다. Foot_IK.L / .R은 G로 발을 옮깁니다.
발 위치가 다리 길이보다 멀어지면 닿지 않으니 걸음 너비를 줄이세요.
Face 뼈 컬렉션을 표시하면 Jaw, Eye, Brow를 따로 조절할 수 있습니다. Blink와 LowerLid가 위아래 눈꺼풀입니다.
Cheek를 위로 움직이면 볼에 보조개가 생깁니다. 무릎과 발목은 포즈에 맞춰 부피가 자동으로 변합니다.
액션을 복제하고 변경 뒤 I로 키를 넣으면 원래 동작을 보존할 수 있습니다.
조형 수정 시 Pose Mode에서 나와 Outliner에서 해당 메시의 선택 제한을 해제하세요.
스튜디오 소품은 뷰포트에서 숨겨 두었으며 렌더에만 나타납니다.
오브젝트 색은 뷰포트용입니다. 실제 미세 점토 결은 Cycles 렌더에서 보입니다.
"""
bpy.data.texts.new('START • 조작 안내').write(guide)
(OUT/'조작 안내.txt').write_text(guide)
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'model/Para-Master.blend'),compress=True)
bpy.ops.object.mode_set(mode='OBJECT')
for ob in studio.objects:ob.hide_set(False)
for ob in deforms:ob.hide_select=False
log('Saved')
