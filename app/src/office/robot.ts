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

  // 머리: 동그란 알 모양(가로가 조금 넓다). 얼굴판은 머리 곡면을 따라 휜 어두운 띠, 눈은 식별색.
  const head = new THREE.Group();
  head.position.set(0, SEAT + 0.29, 0);
  const R = 0.15;
  const SX = 1.12;
  const SY = 0.92;
  const cy = 0.14;
  const ball = mesh(new THREE.SphereGeometry(R, 40, 28), shell, 0, cy, 0);
  ball.scale.set(SX, SY, 1);
  head.add(ball);
  // 얼굴판: 같은 타원구의 앞쪽 조각을 조금 크게 덧씌운다.
  const visor = mesh(new THREE.SphereGeometry(R * 1.02, 40, 20, Math.PI / 2 - 0.62, 1.24, Math.PI / 2 - 0.34, 0.68), dark, 0, cy, 0);
  visor.scale.set(SX, SY, 1);
  visor.castShadow = false;
  head.add(visor);
  for (const x of [-0.055, 0.055]) {
    const eye = mesh(new THREE.CapsuleGeometry(0.016, 0.026, 4, 12), glow, x, cy + 0.005, R * 1.02 - Math.abs(x) * 0.16 + 0.004);
    eye.castShadow = false;
    head.add(eye);
  }
  const top = cy + R * SY;
  if (ai === "claude") {
    head.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 8), joint, 0, top + 0.035, 0));
    head.add(mesh(new THREE.SphereGeometry(0.032, 20, 14), accent, 0, top + 0.085, 0));
  } else if (ai === "codex") {
    for (const x of [-1, 1]) head.add(mesh(new THREE.SphereGeometry(0.05, 20, 14).scale(0.55, 1, 1), accent, x * R * SX, cy, 0));
  } else {
    for (const x of [-0.07, 0.07]) {
      const rod = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 8), joint, x * 1.1, top + 0.02, 0);
      rod.rotation.z = x < 0 ? 0.3 : -0.3;
      head.add(rod, mesh(new THREE.SphereGeometry(0.024, 16, 12), accent, x * 1.45, top + 0.065, 0));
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
