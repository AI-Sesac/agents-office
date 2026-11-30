/**
 * 방 하나의 디오라마. 바닥과 두 벽이 있는 잘라낸 방에 책상, 로봇, 소파, 화분을 놓는다. (docs/기획서.md 7.2)
 * 모델 파일 없이 둥근 상자와 원기둥으로 직접 만든다. 깔끔한 일러스트처럼 보이게 면마다 한 가지 색만 쓴다.
 * 방의 가운데가 원점, 바닥의 윗면이 y=0이다. 보는 쪽은 +x, +z이고 벽은 -x와 -z에 있다.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Look, Seat } from "./layout";
import { makeRobot } from "./robot";

export const ROOM = { w: 6.2, d: 4.4, h: 2.7, wall: 0.2, floor: 0.28 };
/** 방마다 고르는 분위기: 벽, 깔개, 소파의 색. */
export const THEMES = [
  { wall: "#f3d9c8", wallSide: "#e7c3ae", rug: "#e9a98f", sofa: "#6f8fa6", cushion: "#f4d58d" },
  { wall: "#cfe1ec", wallSide: "#b6cfdd", rug: "#7fa7c4", sofa: "#e7a977", cushion: "#f6ead7" },
  { wall: "#d8e6cf", wallSide: "#c0d4b4", rug: "#8fb58a", sofa: "#c9837a", cushion: "#f4e3b5" },
  { wall: "#e6d6ee", wallSide: "#d2bfdd", rug: "#b79ad0", sofa: "#6fa39b", cushion: "#f7d9c4" },
  { wall: "#f6e6b8", wallSide: "#e8d49b", rug: "#e3b659", sofa: "#7c8fb8", cushion: "#f3c9b5" },
  { wall: "#ebe6dd", wallSide: "#d8d1c5", rug: "#5f9ea0", sofa: "#d98c6a", cushion: "#f2e2b3" },
];
export type Theme = (typeof THEMES)[number];
/**
 * 움직이는 로봇 하나. 상태마다 하는 짓이 다르다.
 * - working: 자판을 두드리고 화면을 훑는다. 책상에 식별색 빛이 번진다.
 * - waiting: 일하는 동료 쪽을 힐끔거리고 손가락으로 무릎을 두드린다.
 * - done: 방을 둘러보다가 가끔 기지개를 켠다.
 * - sleep: 고개를 숙이고 숨 쉬듯 들썩이며, 머리 위로 z가 떠오른다.
 */
export type Motion = {
  state: "working" | "waiting" | "done" | "sleep";
  body: THREE.Object3D;
  arms: THREE.Object3D[];
  head: THREE.Object3D;
  rest: number[];
  restZ: number[];
  headRest: number;
  phase: number;
  /** waiting: 일하는 자리 쪽으로 고개를 돌리는 정도(+는 +x 쪽). */
  look: number;
  pad?: THREE.Mesh;
  zs?: THREE.Sprite[];
};

const WOOD = "#e7c49a";
const WOOD_DARK = "#c99f72";
const WHITE = "#fbf8f3";
const GREY = "#d9dde2";
const INK = "#3b4250";

const mats = new Map<string, THREE.MeshLambertMaterial>();
const mat = (color: string) => mats.get(color) ?? (mats.set(color, new THREE.MeshLambertMaterial({ color })), mats.get(color)!);

/** 그림자를 주고받는 도형 하나. 방을 다시 지을 때 버릴 수 있게 표시해 둔다. */
function put(g: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material | string, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, typeof material === "string" ? mat(material) : material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.own = true;
  g.add(m);
  return m;
}
const box = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2));
const rod = (r: number, h: number, top = r) => new THREE.CylinderGeometry(top, r, h, 28);

function shell(g: THREE.Group, t: Theme) {
  const { w, d, h, wall, floor } = ROOM;
  // 바닥과 깔린 널. 벽 밑까지 받친다.
  put(g, box(w + wall, floor, d + wall, 0.04), WOOD_DARK, -wall / 2, -floor / 2, -wall / 2);
  put(g, box(w, 0.02, d, 0.005), WOOD, 0, 0.005, 0).castShadow = false;
  for (let i = 1; i < 8; i++) put(g, box(w, 0.004, 0.012, 0.001), WOOD_DARK, 0, 0.018, -d / 2 + (i * d) / 8).castShadow = false;
  // 두 벽과 걸레받이.
  put(g, box(wall, h, d + wall, 0.04), t.wallSide, -w / 2 - wall / 2, h / 2, -wall / 2);
  put(g, box(w, h, wall, 0.04), t.wall, 0, h / 2, -d / 2 - wall / 2);
  put(g, box(0.04, 0.14, d, 0.01), WHITE, -w / 2 + 0.02, 0.08, 0);
  put(g, box(w, 0.14, 0.04, 0.01), WHITE, 0, 0.08, -d / 2 + 0.02);
}

const LEAF = ["#5fa777", "#74b98a", "#4e9468"];
const GLASS = () => new THREE.MeshBasicMaterial({ color: "#d6ecf7" });

/** 작은 화분. 선반이나 가구 위에 올린다. */
function pot(g: THREE.Object3D, x: number, y: number, z: number) {
  put(g, rod(0.07, 0.12, 0.085), WHITE, x, y + 0.06, z);
  put(g, new THREE.IcosahedronGeometry(0.13, 1), LEAF[1], x, y + 0.22, z);
}

/** 뒷벽의 창. 유리는 스스로 밝다. */
function windows(g: THREE.Group, kind: number) {
  const back = -ROOM.d / 2;
  const pane = (x: number, w: number, h: number, y: number) => {
    put(g, box(w + 0.2, h + 0.2, 0.08, 0.03), WHITE, x, y, back + 0.03);
    put(g, box(w, h, 0.03, 0.01), GLASS(), x, y, back + 0.07).castShadow = false;
    put(g, box(0.05, h, 0.05, 0.01), WHITE, x, y, back + 0.08);
    put(g, box(w, 0.05, 0.05, 0.01), WHITE, x, y, back + 0.08);
    put(g, box(w + 0.4, 0.06, 0.2, 0.02), WHITE, x, y - h / 2 - 0.13, back + 0.1);
  };
  if (kind === 0) pane(0.95, 2.1, 1.0, 1.7);
  else if (kind === 1) for (const x of [0.25, 1.65]) pane(x, 0.85, 1.3, 1.65);
  else {
    put(g, rod(0.72, 0.08).rotateX(Math.PI / 2), WHITE, 1.0, 1.75, back + 0.03);
    put(g, rod(0.62, 0.03).rotateX(Math.PI / 2), GLASS(), 1.0, 1.75, back + 0.075).castShadow = false;
    put(g, box(0.05, 1.24, 0.05, 0.01), WHITE, 1.0, 1.75, back + 0.08);
    put(g, box(1.24, 0.05, 0.05, 0.01), WHITE, 1.0, 1.75, back + 0.08);
  }
}

/** 벽에 거는 것들. 왼쪽 벽과, 뒷벽의 왼쪽에 건다. */
function wallThings(g: THREE.Group, t: Theme, kind: number) {
  const back = -ROOM.d / 2;
  const left = -ROOM.w / 2;
  const clock = () => {
    put(g, rod(0.26, 0.05).rotateX(Math.PI / 2), INK, -1.75, 1.95, back + 0.03);
    put(g, rod(0.22, 0.052).rotateX(Math.PI / 2), WHITE, -1.75, 1.95, back + 0.035);
    put(g, box(0.025, 0.15, 0.02, 0.005), INK, -1.75, 2.0, back + 0.065);
    put(g, box(0.12, 0.025, 0.02, 0.005), INK, -1.7, 1.95, back + 0.065);
  };
  /** 왼쪽 벽의 액자. inner는 안의 그림 색. */
  const frame = (z: number, y: number, w: number, h: number, inner: string, dot?: string) => {
    put(g, box(0.05, h, w, 0.015), WHITE, left + 0.03, y, z);
    put(g, box(0.052, h - 0.14, w - 0.14, 0.01), inner, left + 0.035, y, z);
    if (dot) put(g, rod(Math.min(w, h) * 0.2, 0.054).rotateZ(Math.PI / 2), dot, left + 0.04, y + 0.05, z + 0.08);
  };
  const shelf = (z: number, y: number, len: number) => put(g, box(0.3, 0.05, len, 0.015), WHITE, left + 0.15, y, z);
  const books = (z: number, y: number) =>
    [t.rug, t.sofa, t.cushion, INK, t.rug].forEach((c, i) => put(g, box(0.2, 0.26 + (i % 2) * 0.05, 0.07, 0.01), c, left + 0.14, y + 0.155 + (i % 2) * 0.025, z + i * 0.09));

  if (kind === 0) {
    clock();
    shelf(-0.9, 1.55, 1.5);
    books(-1.5, 1.55);
    pot(g, left + 0.15, 1.575, -0.45);
    frame(0.95, 1.75, 0.9, 0.7, t.rug, t.cushion);
  } else if (kind === 1) {
    // 화이트보드와 낙서, 펜 받침.
    put(g, box(0.05, 1.0, 1.9, 0.015), GREY, left + 0.03, 1.7, 0.1);
    put(g, box(0.052, 0.88, 1.78, 0.01), WHITE, left + 0.035, 1.7, 0.1);
    [[t.rug, 1.95, -0.35, 0.8], [INK, 1.75, -0.15, 1.2], [t.sofa, 1.55, -0.45, 0.6], [INK, 1.4, 0.3, 0.5]].forEach(([c, y, z, len]) =>
      put(g, box(0.056, 0.035, len as number, 0.01), c as string, left + 0.037, y as number, (z as number) + 0.1).castShadow = false,
    );
    put(g, box(0.1, 0.03, 1.0, 0.01), GREY, left + 0.08, 1.18, 0.1);
    put(g, box(0.03, 0.03, 0.16, 0.01), t.rug, left + 0.09, 1.21, -0.1);
    frame(-1.55, 1.75, 0.5, 0.6, t.sofa);
    put(g, box(0.7, 0.5, 0.05, 0.015), WHITE, -1.75, 1.9, back + 0.03);
    put(g, box(0.56, 0.36, 0.052, 0.01), t.cushion, -1.75, 1.9, back + 0.035);
  } else if (kind === 2) {
    // 포스터 석 장.
    clock();
    frame(-1.1, 1.75, 0.7, 0.95, t.sofa, t.cushion);
    frame(-0.2, 1.9, 0.6, 0.6, t.cushion, t.rug);
    frame(0.75, 1.65, 0.9, 0.7, t.rug);
    frame(-0.2, 1.3, 0.6, 0.4, INK);
  } else {
    // 메모판과 달력, 화분 선반.
    put(g, box(0.05, 0.9, 1.3, 0.015), WOOD_DARK, left + 0.03, 1.75, -0.75);
    put(g, box(0.052, 0.78, 1.18, 0.01), WOOD, left + 0.035, 1.75, -0.75);
    [[t.cushion, 1.95, -1.1], [WHITE, 1.9, -0.7], [t.rug, 1.6, -0.95], [WHITE, 1.55, -0.45], [t.sofa, 1.85, -0.35]].forEach(([c, y, z]) =>
      put(g, box(0.056, 0.22, 0.22, 0.01), c as string, left + 0.037, y as number, z as number).castShadow = false,
    );
    shelf(1.0, 1.5, 1.2);
    pot(g, left + 0.15, 1.525, 0.65);
    pot(g, left + 0.15, 1.525, 1.3);
    put(g, box(0.6, 0.75, 0.05, 0.015), WHITE, -1.75, 1.85, back + 0.03);
    put(g, box(0.6, 0.16, 0.055, 0.015), t.rug, -1.75, 2.145, back + 0.032);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) put(g, box(0.07, 0.07, 0.054, 0.005), r === 1 && c === 2 ? t.rug : GREY, -1.93 + c * 0.12, 1.98 - r * 0.15, back + 0.033).castShadow = false;
  }
}

/** 쉬는 자리의 가운데. 깔개와 탁자가 여기에 놓인다. */
const REST = { x: 0.55, z: 0.95 };

/** 쉬는 자리의 바닥: 둥근 깔개, 네모 깔개, 무늬 타일. */
function floorCover(g: THREE.Group, t: Theme, kind: number) {
  const flat = (geo: THREE.BufferGeometry, color: string, y: number, x = REST.x, z = REST.z) => (put(g, geo, color, x, y, z).castShadow = false);
  if (kind === 0) {
    flat(rod(1.25, 0.02), t.rug, 0.02);
    flat(rod(1.0, 0.022), WHITE, 0.021);
    flat(rod(0.78, 0.024), t.rug, 0.022);
  } else if (kind === 1) {
    flat(box(3.0, 0.02, 1.9, 0.01), t.rug, 0.02);
    flat(box(2.7, 0.022, 1.6, 0.01), WHITE, 0.021);
    flat(box(2.5, 0.024, 1.4, 0.01), t.rug, 0.022);
  } else {
    for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) flat(box(0.56, 0.02, 0.56, 0.01), (i + k) % 2 ? WHITE : t.rug, 0.02, REST.x - 1.2 + i * 0.6, REST.z - 0.6 + k * 0.6);
  }
}

/** 쉬는 자리: 소파와 탁자, 회의 탁자, 책장과 안락의자, 빈백과 낮은 선반. */
function lounge(g: THREE.Group, t: Theme, kind: number) {
  const left = -ROOM.w / 2;
  const lowTable = (x: number, z: number, r: number, h: number) => {
    put(g, rod(r, 0.06), WHITE, x, h, z);
    put(g, rod(0.05, h - 0.04, 0.03), WOOD_DARK, x, (h - 0.04) / 2 + 0.02, z);
    put(g, rod(r * 0.5, 0.03), WOOD_DARK, x, 0.035, z);
  };
  if (kind === 0) {
    put(g, box(0.85, 0.3, 1.7, 0.08), t.sofa, left + 0.55, 0.3, 1.0);
    put(g, box(0.24, 0.62, 1.7, 0.09), t.sofa, left + 0.22, 0.5, 1.0);
    for (const z of [0.22, 1.78]) put(g, box(0.85, 0.5, 0.2, 0.08), t.sofa, left + 0.55, 0.38, z);
    for (const z of [0.68, 1.32]) put(g, box(0.5, 0.14, 0.56, 0.06), WHITE, left + 0.66, 0.5, z);
    put(g, box(0.16, 0.34, 0.34, 0.07), t.cushion, left + 0.42, 0.72, 0.62).rotation.z = -0.25;
    for (const [x, z] of [[0.2, 0.3], [0.9, 0.3], [0.2, 1.7], [0.9, 1.7]]) put(g, rod(0.035, 0.14), WOOD_DARK, left + x, 0.08, z);
    lowTable(REST.x, REST.z, 0.42, 0.36);
    put(g, rod(0.05, 0.08, 0.06), t.cushion, REST.x + 0.1, 0.43, REST.z - 0.1);
  } else if (kind === 1) {
    // 회의 탁자와 걸상 셋, 벽 쪽의 낮은 장.
    lowTable(REST.x, REST.z, 0.62, 0.6);
    put(g, box(0.34, 0.02, 0.24, 0.008), GREY, REST.x - 0.1, 0.64, REST.z + 0.05).rotation.y = 0.4;
    put(g, rod(0.05, 0.08, 0.06), t.cushion, REST.x + 0.28, 0.67, REST.z - 0.2);
    [[t.sofa, 0.3], [t.cushion, 2.4], [t.sofa, 4.5]].forEach(([c, a]) => {
      const x = REST.x + Math.cos(a as number) * 0.95;
      const z = REST.z + Math.sin(a as number) * 0.95;
      put(g, rod(0.2, 0.1), c as string, x, 0.4, z);
      put(g, rod(0.03, 0.34), WOOD_DARK, x, 0.18, z);
      put(g, rod(0.16, 0.025), WOOD_DARK, x, 0.03, z);
    });
    put(g, box(0.5, 0.7, 1.5, 0.03), WHITE, left + 0.27, 0.36, 1.1);
    for (const z of [0.72, 1.1, 1.48]) put(g, box(0.02, 0.5, 0.02, 0.005), INK, left + 0.525, 0.38, z);
    pot(g, left + 0.27, 0.71, 0.65);
    [t.rug, INK, t.cushion].forEach((c, i) => put(g, box(0.3, 0.06, 0.22, 0.01), c, left + 0.27, 0.745 + i * 0.06, 1.4));
  } else if (kind === 2) {
    // 책장과 안락의자, 옆 탁자. 책은 칸 안쪽 판보다 조금 앞으로 낸다. 앞면이 같은 깊이에 있으면 확대할 때 줄무늬로 깨진다(z-fighting).
    put(g, box(0.42, 1.2, 1.6, 0.03), WOOD_DARK, left + 0.22, 0.6, 1.05);
    for (const y of [0.22, 0.6, 0.98]) {
      put(g, box(0.36, 0.3, 1.46, 0.01), WOOD, left + 0.26, y, 1.05).castShadow = false;
      [t.rug, INK, t.cushion, t.sofa, WHITE, t.rug, t.sofa, INK, t.cushion].forEach((c, i) => put(g, box(0.24, 0.2 + ((i + Math.round(y * 5)) % 3) * 0.035, 0.1, 0.01), c, left + 0.345, y - 0.04 + ((i + Math.round(y * 5)) % 3) * 0.018, 0.45 + i * 0.145).castShadow = false);
    }
    const chair = new THREE.Group();
    chair.position.set(REST.x - 0.55, 0, REST.z + 0.15);
    chair.rotation.y = 0.5;
    g.add(chair);
    put(chair, box(0.8, 0.28, 0.76, 0.09), t.sofa, 0, 0.28, 0);
    put(chair, box(0.22, 0.66, 0.76, 0.09), t.sofa, -0.32, 0.52, 0);
    for (const z of [-0.36, 0.36]) put(chair, box(0.74, 0.46, 0.18, 0.08), t.sofa, 0.02, 0.38, z);
    put(chair, box(0.46, 0.13, 0.5, 0.06), WHITE, 0.08, 0.47, 0);
    put(chair, box(0.15, 0.3, 0.3, 0.07), t.cushion, -0.15, 0.66, 0).rotation.z = -0.25;
    lowTable(REST.x + 0.55, REST.z - 0.35, 0.28, 0.46);
    put(g, rod(0.05, 0.08, 0.06), t.cushion, REST.x + 0.5, 0.53, REST.z - 0.3);
    [t.rug, INK].forEach((c, i) => put(g, box(0.26, 0.05, 0.2, 0.01), c, REST.x + 0.62, 0.515 + i * 0.05, REST.z - 0.42));
  } else {
    // 빈백 둘과 낮은 선반.
    [[t.sofa, REST.x - 0.75, REST.z - 0.1, 0.5], [t.cushion, REST.x + 0.35, REST.z + 0.45, 0.44]].forEach(([c, x, z, r]) => {
      const bag = put(g, new THREE.SphereGeometry(r as number, 28, 18), c as string, x as number, (r as number) * 0.62, z as number);
      bag.scale.set(1, 0.68, 1);
      const top = put(g, new THREE.SphereGeometry((r as number) * 0.6, 24, 16), c as string, (x as number) - 0.16, (r as number) * 1.12, (z as number) - 0.1);
      top.scale.set(1, 0.7, 1);
    });
    lowTable(REST.x + 0.6, REST.z - 0.55, 0.26, 0.3);
    put(g, rod(0.05, 0.08, 0.06), t.rug, REST.x + 0.6, 0.37, REST.z - 0.55);
    put(g, box(0.45, 0.5, 1.7, 0.03), WHITE, left + 0.25, 0.26, 1.05);
    for (const z of [0.5, 1.05, 1.6]) put(g, box(0.02, 0.34, 0.44, 0.01), [t.rug, GREY, t.sofa][Math.round((z - 0.5) / 0.55)], left + 0.48, 0.26, z).castShadow = false;
    pot(g, left + 0.25, 0.51, 0.5);
    put(g, new THREE.SphereGeometry(0.13, 20, 14), t.cushion, left + 0.25, 0.64, 1.3);
  }
}

/** 뒤쪽 두 구석. 왼쪽 구석의 소품은 방마다 다르고, 오른쪽 구석에는 스탠드가 선다. */
function corners(g: THREE.Group, t: Theme, kind: number) {
  const { w, d } = ROOM;
  const px = -w / 2 + 0.5;
  const pz = -d / 2 + 0.5;
  const planter = () => {
    put(g, rod(0.19, 0.36, 0.24), WHITE, px, 0.19, pz);
    put(g, rod(0.22, 0.03), WOOD_DARK, px, 0.37, pz);
  };
  if (kind === 0) {
    planter();
    put(g, rod(0.03, 0.4), WOOD_DARK, px, 0.55, pz);
    for (const [x, y, z, r, c] of [[0, 0.72, 0, 0.3, 0], [0.18, 0.95, 0.05, 0.22, 1], [-0.16, 0.98, -0.08, 0.24, 2], [0.02, 1.2, 0, 0.2, 1]]) put(g, new THREE.IcosahedronGeometry(r, 1), LEAF[c], px + x, y, pz + z);
  } else if (kind === 1) {
    // 잎이 길쭉한 화분.
    planter();
    for (let i = 0; i < 7; i++) {
      const leaf = put(g, new THREE.ConeGeometry(0.075, 0.95 - (i % 3) * 0.14, 5).translate(0, 0.45, 0), LEAF[i % 3], px, 0.36, pz);
      leaf.rotation.set(0.32 + (i % 2) * 0.16, (i * Math.PI * 2) / 7, 0, "YXZ");
      leaf.scale.z = 0.45;
    }
  } else if (kind === 2) {
    // 정수기.
    put(g, box(0.42, 0.95, 0.42, 0.05), WHITE, px, 0.48, pz);
    put(g, rod(0.15, 0.4, 0.15), new THREE.MeshLambertMaterial({ color: "#bfe3f5" }), px, 1.17, pz);
    put(g, rod(0.07, 0.06), "#9fcfe8", px, 1.4, pz);
    put(g, box(0.3, 0.2, 0.03, 0.01), GREY, px, 0.72, pz + 0.215);
    for (const [x, c] of [[-0.07, t.rug], [0.07, "#7fb2d9"]] as const) put(g, box(0.05, 0.05, 0.05, 0.01), c, px + x, 0.76, pz + 0.24);
  } else {
    // 서랍장과 그 위의 화분, 책.
    put(g, box(0.5, 0.9, 0.5, 0.04), GREY, px, 0.45, pz);
    for (const y of [0.2, 0.47, 0.74]) {
      put(g, box(0.42, 0.22, 0.02, 0.01), WHITE, px, y, pz + 0.25);
      put(g, box(0.14, 0.03, 0.03, 0.008), INK, px, y, pz + 0.265);
    }
    pot(g, px - 0.1, 0.9, pz);
    [t.rug, t.cushion].forEach((c, i) => put(g, box(0.2, 0.05, 0.26, 0.01), c, px + 0.14, 0.925 + i * 0.05, pz));
  }
  // 스탠드. 갓은 스스로 밝다.
  const lx = w / 2 - 0.4;
  const lz = -d / 2 + 0.4;
  put(g, rod(0.17, 0.04), INK, lx, 0.03, lz);
  put(g, rod(0.022, 1.5), INK, lx, 0.78, lz);
  put(g, rod(0.25, 0.34, 0.15), new THREE.MeshBasicMaterial({ color: "#fff1c9" }), lx, 1.66, lz);
}

/** 책상 하나: 책상, 의자, 화면, 자판, 컵. 로봇은 벽을 등지고 앞(+z)을 본다. 꺼진 자리에는 로봇이 없다. */
/** 슬립의 z. 글꼴로 한 번 그려 모든 로봇이 함께 쓴다. */
let zTexture: THREE.CanvasTexture | null = null;
function zSprite(): THREE.Sprite {
  if (!zTexture) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!;
    x.fillStyle = INK;
    x.font = "bold 54px -apple-system, sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText("z", 32, 30);
    zTexture = new THREE.CanvasTexture(c);
  }
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: zTexture, transparent: true, depthWrite: false, opacity: 0 }));
}

function desk(g: THREE.Group, s: Seat, color: string, motions: Motion[], workX: number | null) {
  const d = new THREE.Group();
  d.position.set(s.x, 0, -ROOM.d / 2 + 1.75);
  g.add(d);
  // 책상.
  put(d, box(1.25, 0.06, 0.66, 0.025), WHITE, 0, 0.5, 0);
  for (const [x, z] of [[-0.55, -0.26], [0.55, -0.26], [-0.55, 0.26], [0.55, 0.26]]) put(d, rod(0.03, 0.47, 0.035), WOOD_DARK, x, 0.235, z);
  put(d, box(0.34, 0.3, 0.5, 0.025), GREY, 0.38, 0.33, 0.02);
  put(d, box(0.26, 0.02, 0.02, 0.005), INK, 0.38, 0.38, 0.275);
  // 화면은 로봇 쪽을 본다. 보는 쪽에서는 뒷면과 식별색 점이 보인다.
  put(d, rod(0.11, 0.02), GREY, -0.05, 0.54, 0.16);
  put(d, box(0.05, 0.2, 0.04, 0.01), GREY, -0.05, 0.63, 0.17);
  put(d, box(0.62, 0.38, 0.05, 0.02), s.state === "off" ? GREY : WHITE, -0.05, 0.86, 0.15);
  // 화면: 진행 중에는 식별색, 슬립과 꺼짐에는 꺼져 있다.
  const lit = s.state === "working" ? color : s.state === "done" || s.state === "waiting" ? "#aebccb" : INK;
  put(d, box(0.56, 0.32, 0.01, 0.004), new THREE.MeshBasicMaterial({ color: lit }), -0.05, 0.86, 0.122).castShadow = false;
  put(d, rod(0.035, 0.012).rotateX(Math.PI / 2), s.state === "off" ? GREY : new THREE.MeshBasicMaterial({ color }), -0.05, 0.86, 0.178).castShadow = false;
  // 자판과 컵.
  put(d, box(0.42, 0.025, 0.15, 0.01), GREY, -0.05, 0.545, -0.14);
  put(d, rod(0.045, 0.1, 0.05), s.state === "off" ? GREY : color, 0.45, 0.58, -0.12);
  // 의자.
  const away = s.state === "off";
  const c = new THREE.Group();
  c.position.set(away ? 0.3 : 0, 0, away ? -0.95 : -0.62);
  c.rotation.y = away ? -0.7 : 0;
  d.add(c);
  put(c, rod(0.24, 0.035), INK, 0, 0.03, 0);
  put(c, rod(0.03, 0.2), INK, 0, 0.14, 0);
  put(c, box(0.46, 0.08, 0.44, 0.035), INK, 0, 0.26, 0);
  put(c, box(0.44, 0.5, 0.08, 0.035), INK, 0, 0.56, -0.2);
  if (away) return;

  const robot = makeRobot(s.ai, color);
  robot.body.scale.setScalar(1.3);
  robot.body.position.set(0, 0.03, -0.6);
  d.add(robot.body);
  const { arms, head } = robot;
  // 대기 중에는 손을 무릎에 두고, 일하는 중에는 자판에 올린다.
  arms.forEach((arm) => (arm.rotation.x = s.state === "working" ? -1.2 : -0.35));
  // 슬립이면 고개를 숙이고 있다.
  if (s.state === "sleep") head.rotation.x = 0.42;
  if (s.state === "working") head.rotation.x = 0.1;
  const motion: Motion = {
    state: s.state as Motion["state"],
    body: robot.body,
    arms,
    head,
    rest: arms.map((a) => a.rotation.x),
    restZ: arms.map((a) => a.rotation.z),
    headRest: head.rotation.x,
    phase: Math.random() * 6,
    look: workX === null ? 0 : Math.sign(workX - s.x) * 0.55,
  };
  if (s.state === "working") {
    // 일하는 자리의 책상에는 식별색 빛이 번진다.
    motion.pad = put(d, box(0.9, 0.006, 0.4, 0.003), new THREE.MeshBasicMaterial({ color, transparent: true }), -0.05, 0.534, -0.08);
    motion.pad.castShadow = false;
  }
  if (s.state === "sleep") {
    motion.zs = [0, 1, 2].map(() => zSprite());
    d.add(...motion.zs);
  }
  motions.push(motion);
}

/** t초일 때의 자세. 매 장면마다 부른다. */
export function animate(m: Motion, t: number) {
  const { arms, head, rest, restZ, headRest: h0, phase: ph } = m;
  if (m.state === "working") {
    // 자판을 두드리는 팔, 화면을 훑는 머리, 숨 쉬듯 밝아지는 빛.
    arms.forEach((arm, i) => (arm.rotation.x = rest[i] + Math.sin(t * 11 + ph + i * Math.PI) * 0.14));
    head.rotation.x = h0 + Math.sin(t * 2.2 + ph) * 0.05;
    head.rotation.y = Math.sin(t * 0.9 + ph) * 0.14;
    (m.pad!.material as THREE.MeshBasicMaterial).opacity = 0.3 + (Math.sin(t * 3 + ph) + 1) * 0.12;
  } else if (m.state === "waiting") {
    // 일하는 동료 쪽을 보다가 잠깐씩 앞을 본다. 한 손으로 무릎을 두드린다.
    head.rotation.y = m.look * (0.6 + 0.4 * Math.sin(t * 0.7 + ph));
    head.rotation.x = h0 + Math.sin(t * 1.3 + ph) * 0.03;
    arms[1].rotation.x = rest[1] + Math.max(0, Math.sin(t * 7 + ph)) * 0.12;
  } else if (m.state === "done") {
    // 10초에 한 번 두 팔을 머리 위로 들어 기지개를 켠다. 그 밖에는 방을 천천히 둘러본다.
    const at = (t + ph * 2) % 10;
    // 올리고, 꼭대기에서 잠깐 버티고, 내린다.
    const k = at < 2.4 ? Math.min(1, Math.sin((Math.PI * at) / 2.4) * 1.7) : 0;
    arms.forEach((arm, i) => {
      arm.rotation.x = rest[i] + (-2.75 - rest[i]) * k;
      arm.rotation.z = restZ[i] * (1 + 2.5 * k);
    });
    head.rotation.x = h0 - 0.28 * k + Math.sin(t * 0.8 + ph) * 0.03;
    head.rotation.y = Math.sin(t * 0.45 + ph) * 0.32 * (1 - k);
  } else {
    // 숨 쉬듯 고개가 들썩이고, z가 하나씩 떠올라 사라진다.
    head.rotation.x = h0 + Math.sin(t * 1.2 + ph) * 0.05;
    m.body.scale.y = 1.3 * (1 + Math.sin(t * 1.2 + ph) * 0.012);
    m.zs!.forEach((z, i) => {
      const u = (t * 0.3 + i / 3 + ph) % 1;
      z.position.set(0.14 + u * 0.24, 1.02 + u * 0.38, -0.4);
      z.scale.setScalar(0.13 + u * 0.12);
      (z.material as THREE.SpriteMaterial).opacity = Math.sin(Math.PI * u) * 0.8;
    });
  }
}

/** 방 하나를 짓는다. 움직이는 로봇을 motions에 담아 돌려준다. */
export function buildRoom(seats: Seat[], look: Look, colorOf: (ai: Seat["ai"]) => string): { group: THREE.Group; motions: Motion[] } {
  const group = new THREE.Group();
  const motions: Motion[] = [];
  const workX = seats.find((s) => s.state === "working")?.x ?? null;
  const theme = THEMES[look.color % THEMES.length];
  shell(group, theme);
  windows(group, look.window);
  wallThings(group, theme, look.wall);
  floorCover(group, theme, look.floor);
  lounge(group, theme, look.lounge);
  corners(group, theme, look.prop);
  for (const s of seats) desk(group, s, colorOf(s.ai), motions, workX);
  return { group, motions };
}
