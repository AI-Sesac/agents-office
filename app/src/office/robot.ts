/**
 * AI 로봇. 모델 파일 없이 도형으로 직접 만든다. 몸은 무채색이고 눈, 가슴, 손, 머리 장식에만 그 AI의 식별색을 쓴다.
 * AI마다 머리 장식이 다르다: 클로드는 안테나 하나, 코덱스는 양옆의 귀, 제미나이는 안테나 둘.
 * 앉은 자세로 만든다. 앞(+z)을 본다. 바닥이 y=0이고 엉덩이가 의자 높이에 온다.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Ai } from "../roles";

export type Robot = { body: THREE.Group; arms: THREE.Group[]; head: THREE.Group };

const SEAT = 0.2;

export function makeRobot(ai: Ai, color: string): Robot {
  const shell = new THREE.MeshStandardMaterial({ color: "#f7f8f9", roughness: 0.42, metalness: 0.05 });
  const joint = new THREE.MeshStandardMaterial({ color: "#9aa2ac", roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: "#232830", roughness: 0.35 });
  const accent = new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.35) });
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    // 자리마다 새로 만든 것이라, 장면을 다시 지을 때 버려야 한다.
    m.userData.own = true;
    return m;
  };
  const body = new THREE.Group();

  // 몸통과 가슴의 불.
  body.add(mesh(new RoundedBoxGeometry(0.25, 0.23, 0.19, 5, 0.075), shell, 0, SEAT + 0.13, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 24).rotateX(Math.PI / 2), accent, 0, SEAT + 0.15, 0.096));
  body.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 20), joint, 0, SEAT + 0.265, 0));

  // 머리: 큰 머리에 어두운 얼굴판, 식별색 눈.
  const head = new THREE.Group();
  head.position.set(0, SEAT + 0.29, 0);
  head.add(mesh(new RoundedBoxGeometry(0.34, 0.25, 0.27, 6, 0.1), shell, 0, 0.125, 0));
  head.add(mesh(new RoundedBoxGeometry(0.26, 0.14, 0.03, 4, 0.05), dark, 0, 0.125, 0.125));
  for (const x of [-0.06, 0.06]) head.add(mesh(new THREE.CapsuleGeometry(0.017, 0.028, 4, 12), glow, x, 0.13, 0.142));
  if (ai === "claude") {
    head.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8), joint, 0, 0.29, 0));
    head.add(mesh(new THREE.SphereGeometry(0.032, 20, 14), accent, 0, 0.35, 0));
  } else if (ai === "codex") {
    for (const x of [-0.178, 0.178]) head.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 24).rotateZ(Math.PI / 2), accent, x, 0.125, 0));
  } else {
    for (const x of [-0.08, 0.08]) {
      const rod = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 8), joint, x, 0.28, 0);
      rod.rotation.z = x < 0 ? 0.3 : -0.3;
      head.add(rod, mesh(new THREE.SphereGeometry(0.024, 16, 12), accent, x * 1.28, 0.325, 0));
    }
  }
  body.add(head);

  // 팔: 어깨에서 돈다. 손은 식별색.
  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.155, SEAT + 0.2, 0);
    arm.add(mesh(new THREE.SphereGeometry(0.042, 16, 12), joint));
    arm.add(mesh(new THREE.CapsuleGeometry(0.032, 0.1, 4, 12), shell, 0, -0.09, 0));
    arm.add(mesh(new THREE.SphereGeometry(0.04, 16, 12), accent, 0, -0.175, 0));
    arm.rotation.z = side * 0.12;
    body.add(arm);
    return arm;
  });

  // 다리: 허벅지는 앞으로, 정강이는 아래로.
  for (const side of [-1, 1]) {
    body.add(mesh(new THREE.CapsuleGeometry(0.04, 0.1, 4, 12).rotateX(Math.PI / 2), shell, side * 0.065, SEAT + 0.035, 0.1));
    body.add(mesh(new THREE.CapsuleGeometry(0.036, 0.09, 4, 12), shell, side * 0.065, SEAT - 0.06, 0.185));
    body.add(mesh(new RoundedBoxGeometry(0.075, 0.045, 0.12, 3, 0.02), dark, side * 0.065, SEAT - 0.155, 0.205));
  }
  return { body, arms, head };
}
