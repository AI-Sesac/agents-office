/**
 * 방 하나의 디오라마. 바닥과 두 벽이 있는 잘라낸 방에 책상, 로봇, 소파, 화분을 놓는다. (docs/기획서.md 7.2)
 * 모델 파일 없이 둥근 상자와 원기둥으로 직접 만든다. 깔끔한 일러스트처럼 보이게 면마다 한 가지 색만 쓴다.
 * 방의 가운데가 원점, 바닥의 윗면이 y=0이다. 보는 쪽은 +x, +z이고 벽은 -x와 -z에 있다.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Seat } from "./layout";
import { makeRobot } from "./robot";

export const ROOM = { w: 5.6, d: 4.4, h: 2.7, wall: 0.2, floor: 0.28 };
/** 방마다 고르는 분위기: 벽, 깔개, 소파의 색. */
export const THEMES = [
  { wall: "#f3d9c8", wallSide: "#e7c3ae", rug: "#e9a98f", sofa: "#6f8fa6", cushion: "#f4d58d" },
  { wall: "#cfe1ec", wallSide: "#b6cfdd", rug: "#7fa7c4", sofa: "#e7a977", cushion: "#f6ead7" },
  { wall: "#d8e6cf", wallSide: "#c0d4b4", rug: "#8fb58a", sofa: "#c9837a", cushion: "#f4e3b5" },
  { wall: "#e6d6ee", wallSide: "#d2bfdd", rug: "#b79ad0", sofa: "#6fa39b", cushion: "#f7d9c4" },
  { wall: "#f6e6b8", wallSide: "#e8d49b", rug: "#e3b659", sofa: "#7c8fb8", cushion: "#f3c9b5" },
];
export type Theme = (typeof THEMES)[number];
export type Typing = { arms: THREE.Object3D[]; head: THREE.Object3D; rest: number[]; headRest: number; phase: number; pad: THREE.Mesh };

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

function wallThings(g: THREE.Group, t: Theme) {
  const { w, d } = ROOM;
  const back = -d / 2;
  const left = -w / 2;
  // 뒷벽의 창. 유리는 스스로 밝다.
  put(g, box(2.3, 1.2, 0.08, 0.03), WHITE, 0.9, 1.7, back + 0.03);
  put(g, box(2.1, 1.0, 0.03, 0.01), new THREE.MeshBasicMaterial({ color: "#d6ecf7" }), 0.9, 1.7, back + 0.07).castShadow = false;
  put(g, box(0.05, 1.0, 0.05, 0.01), WHITE, 0.9, 1.7, back + 0.08);
  put(g, box(2.1, 0.05, 0.05, 0.01), WHITE, 0.9, 1.7, back + 0.08);
  put(g, box(2.5, 0.06, 0.2, 0.02), WHITE, 0.9, 1.07, back + 0.1);
  // 뒷벽의 시계.
  put(g, rod(0.26, 0.05).rotateX(Math.PI / 2), INK, -1.75, 1.95, back + 0.03);
  put(g, rod(0.22, 0.052).rotateX(Math.PI / 2), WHITE, -1.75, 1.95, back + 0.035);
  put(g, box(0.025, 0.15, 0.02, 0.005), INK, -1.75, 2.0, back + 0.065);
  put(g, box(0.12, 0.025, 0.02, 0.005), INK, -1.7, 1.95, back + 0.065);
  // 왼쪽 벽의 선반과 책, 액자.
  put(g, box(0.3, 0.05, 1.5, 0.015), WHITE, left + 0.15, 1.55, -0.9);
  [t.rug, t.sofa, t.cushion, INK, t.rug].forEach((c, i) => put(g, box(0.2, 0.26 + (i % 2) * 0.05, 0.07, 0.01), c, left + 0.14, 1.72 + (i % 2) * 0.025, -1.5 + i * 0.09));
  put(g, rod(0.07, 0.12, 0.085), WHITE, left + 0.15, 1.64, -0.45);
  put(g, new THREE.IcosahedronGeometry(0.13, 1), "#6fae7f", left + 0.15, 1.8, -0.45);
  put(g, box(0.05, 0.7, 0.9, 0.015), WHITE, left + 0.03, 1.75, 0.95);
  put(g, box(0.052, 0.56, 0.76, 0.01), t.rug, left + 0.035, 1.75, 0.95);
  put(g, rod(0.16, 0.054).rotateZ(Math.PI / 2), t.cushion, left + 0.04, 1.8, 1.05);
}

function lounge(g: THREE.Group, t: Theme) {
  const { w, d } = ROOM;
  const left = -w / 2;
  // 깔개.
  put(g, rod(1.25, 0.02), t.rug, 0.75, 0.02, 0.85).castShadow = false;
  put(g, rod(1.0, 0.022), WHITE, 0.75, 0.021, 0.85).castShadow = false;
  put(g, rod(0.78, 0.024), t.rug, 0.75, 0.022, 0.85).castShadow = false;
  // 왼쪽 벽 앞의 소파.
  put(g, box(0.85, 0.3, 1.7, 0.08), t.sofa, left + 0.55, 0.3, 1.0);
  put(g, box(0.24, 0.62, 1.7, 0.09), t.sofa, left + 0.22, 0.5, 1.0);
  for (const z of [0.22, 1.78]) put(g, box(0.85, 0.5, 0.2, 0.08), t.sofa, left + 0.55, 0.38, z);
  for (const z of [0.68, 1.32]) put(g, box(0.5, 0.14, 0.56, 0.06), WHITE, left + 0.66, 0.5, z);
  put(g, box(0.16, 0.34, 0.34, 0.07), t.cushion, left + 0.42, 0.72, 0.62).rotation.z = -0.25;
  for (const [x, z] of [[0.2, 0.3], [0.9, 0.3], [0.2, 1.7], [0.9, 1.7]]) put(g, rod(0.035, 0.14), WOOD_DARK, left + x, 0.08, z);
  // 낮은 탁자와 찻잔.
  put(g, rod(0.42, 0.06), WHITE, 0.75, 0.36, 0.85);
  put(g, rod(0.05, 0.32, 0.03), WOOD_DARK, 0.75, 0.17, 0.85);
  put(g, rod(0.2, 0.03), WOOD_DARK, 0.75, 0.035, 0.85);
  put(g, rod(0.05, 0.08, 0.06), t.cushion, 0.85, 0.43, 0.75);
  // 벽 구석의 큰 화분.
  const px = left + 0.5;
  const pz = -d / 2 + 0.5;
  put(g, rod(0.19, 0.36, 0.24), WHITE, px, 0.19, pz);
  put(g, rod(0.22, 0.03), WOOD_DARK, px, 0.37, pz);
  for (const [x, y, z, r, c] of [[0, 0.72, 0, 0.3, "#5fa777"], [0.18, 0.95, 0.05, 0.22, "#74b98a"], [-0.16, 0.98, -0.08, 0.24, "#4e9468"], [0.02, 1.2, 0, 0.2, "#74b98a"]] as const) {
    put(g, new THREE.IcosahedronGeometry(r, 1), c, px + x, y, pz + z);
  }
  put(g, rod(0.03, 0.4), WOOD_DARK, px, 0.55, pz);
  // 뒤쪽 구석의 스탠드. 갓은 스스로 밝다.
  const lx = w / 2 - 0.4;
  const lz = -d / 2 + 0.4;
  put(g, rod(0.17, 0.04), INK, lx, 0.03, lz);
  put(g, rod(0.022, 1.5), INK, lx, 0.78, lz);
  put(g, rod(0.25, 0.34, 0.15), new THREE.MeshBasicMaterial({ color: "#fff1c9" }), lx, 1.66, lz);
}

/** 책상 하나: 책상, 의자, 화면, 자판, 컵. 로봇은 벽을 등지고 앞(+z)을 본다. 꺼진 자리에는 로봇이 없다. */
function desk(g: THREE.Group, s: Seat, color: string, typing: Typing[]) {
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
  const lit = s.state === "working" ? color : s.state === "idle" ? "#aebccb" : INK;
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
  if (s.state !== "working") return;
  head.rotation.x = 0.1;
  // 일하는 자리의 책상에는 식별색 빛이 번진다.
  const pad = put(d, box(0.9, 0.006, 0.4, 0.003), new THREE.MeshBasicMaterial({ color, transparent: true }), -0.05, 0.534, -0.08);
  pad.castShadow = false;
  typing.push({ arms, head, rest: arms.map((a) => a.rotation.x), headRest: head.rotation.x, phase: Math.random() * 6, pad });
}

/** 방 하나를 짓는다. 움직여야 하는 것(일하는 로봇)을 typing에 담아 돌려준다. */
export function buildRoom(seats: Seat[], theme: Theme, colorOf: (ai: Seat["ai"]) => string): { group: THREE.Group; typing: Typing[] } {
  const group = new THREE.Group();
  const typing: Typing[] = [];
  shell(group, theme);
  wallThings(group, theme);
  lounge(group, theme);
  for (const s of seats) desk(group, s, colorOf(s.ai), typing);
  return { group, typing };
}
