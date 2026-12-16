import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';

// The starter path uses the authored boardwalk. For relocated gates build each
// plank across the actual route, including its rise from the pier to the park.
export function connectDeck(route: Vector3[]) {
  const deck = new Group();
  if (route.length < 2) return deck;
  const boards: Object3D[] = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i];
    const d = b.clone().sub(a);
    const length = d.length();
    if (length < 0.001) continue;
    const steps = Math.ceil(length / 0.35);
    for (let j = 0; j < steps; j++) {
      const plank = new Object3D();
      plank.position.lerpVectors(a, b, (j + 0.5) / steps);
      plank.position.y -= 0.128;
      plank.scale.set(1.67, 0.256, length / steps + 0.004);
      plank.rotation.set(-Math.asin(d.y / length), Math.atan2(d.x, d.z), 0, 'YXZ');
      plank.updateMatrix();
      boards.push(plank);
    }
  }
  if (boards.length) {
    const wood = new InstancedMesh(
      new BoxGeometry(),
      new MeshStandardMaterial({ roughness: 0.87 }),
      boards.length,
    );
    const colors = [0xbd7741, 0xca8247, 0xb87039, 0xd08d50, 0xca8247].map((n) => new Color(n));
    boards.forEach((plank, i) => {
      wood.setMatrixAt(i, plank.matrix);
      wood.setColorAt(i, colors[i % colors.length]);
    });
    deck.add(wood);
  }
  return deck;
}
