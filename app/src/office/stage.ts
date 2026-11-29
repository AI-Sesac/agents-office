/**
 * 오피스의 3D 장면. 한 번에 방 하나를 디오라마로 그린다. (docs/기획서.md 7.2)
 * React 밖에서 Three.js를 직접 다룬다. 자리는 layout.ts가 정하고, 방은 diorama.ts가 짓고, 여기서는 그리기만 한다.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Ai } from "../roles";
import { ROOM, buildRoom, type Typing } from "./diorama";
import type { Look, Seat } from "./layout";

/** 화면의 점. 장면의 자리를 이름표가 놓일 화면 좌표로 바꾼 것. */
export type Project = (x: number, y: number, z: number) => { x: number; y: number };
export type Stage = {
  /** 방을 그린다. look은 방의 생김새다. null이면 비운다. */
  show(room: { seats: Seat[]; look: Look } | null): void;
  /** 다시 그린다. 이름표가 새로 생긴 뒤에 자리를 맞출 때 쓴다. */
  refresh(): void;
  dispose(): void;
};
/** 책상이 놓이는 깊이. 이름표를 로봇 위에 놓을 때 쓴다. */
export const DESK_Z = -ROOM.d / 2 + 1.75;

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** movable이 false이면 끌거나 확대하지 못한다(대화 화면 옆의 작은 오피스). */
export function createStage(canvas: HTMLCanvasElement, onDraw: (project: Project) => void, movable = true): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const VIEW = new THREE.Vector3(1, 0.82, 1).normalize();
  const CENTER = new THREE.Vector3(-0.1, ROOM.h / 2 - 0.25, -0.1);
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = movable;
  controls.enableRotate = false;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  controls.minZoom = 0.8;
  controls.maxZoom = 5;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };

  // 밝고 고른 빛에 부드러운 그림자 하나. 일러스트처럼 면이 또렷하게 나뉜다.
  scene.add(new THREE.HemisphereLight(0xffffff, 0xf1e6d8, 2.1));
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.7);
  sun.position.set(5, 9, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
  scene.add(sun, sun.target);
  // 방 밑의 옅은 그림자.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.1 }));
  ground.position.y = -ROOM.floor;
  ground.receiveShadow = true;
  scene.add(ground);
  const world = new THREE.Group();
  scene.add(world);

  let typing: Typing[] = [];
  let frame = 0;
  let gone = false;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const v = new THREE.Vector3();
  const project: Project = (x, y, z) => {
    v.set(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight };
  };

  function tick(now: number) {
    frame = 0;
    if (gone) return;
    const t = now / 1000;
    for (const w of typing) {
      // 자판을 두드리는 팔, 화면을 훑는 머리, 숨 쉬듯 밝아지는 빛.
      w.arms.forEach((arm, i) => (arm.rotation.x = w.rest[i] + Math.sin(t * 11 + w.phase + i * Math.PI) * 0.14));
      w.head.rotation.x = w.headRest + Math.sin(t * 2.2 + w.phase) * 0.05;
      w.head.rotation.y = Math.sin(t * 0.9 + w.phase) * 0.14;
      (w.pad.material as THREE.MeshBasicMaterial).opacity = 0.3 + (Math.sin(t * 3 + w.phase) + 1) * 0.12;
    }
    renderer.render(scene, camera);
    onDraw(project);
    if (typing.length > 0 && !still.matches) frame = requestAnimationFrame(tick);
  }
  const redraw = () => { if (!frame) frame = requestAnimationFrame(tick); };

  /** 방 전체가 보이게 카메라를 맞춘다. 창의 크기가 바뀌어도 방이 잘리지 않는다. */
  function fit(keepZoom: boolean) {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    if (!keepZoom) {
      camera.position.copy(VIEW).multiplyScalar(40).add(CENTER);
      camera.lookAt(CENTER);
      controls.target.copy(CENTER);
      camera.zoom = 1;
    }
    camera.updateMatrixWorld();
    const inverse = camera.matrixWorld.clone().invert();
    let rx = 0;
    let ry = 0;
    for (const x of [-ROOM.w / 2 - ROOM.wall, ROOM.w / 2]) for (const z of [-ROOM.d / 2 - ROOM.wall, ROOM.d / 2]) for (const y of [-ROOM.floor, ROOM.h]) {
      v.set(x, y, z).applyMatrix4(inverse);
      rx = Math.max(rx, Math.abs(v.x));
      ry = Math.max(ry, Math.abs(v.y));
    }
    const half = Math.max(ry, rx / (w / h)) * 1.12;
    camera.left = -half * (w / h);
    camera.right = half * (w / h);
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    controls.update();
    redraw();
  }

  const watch = new ResizeObserver(() => fit(true));
  watch.observe(canvas);
  controls.addEventListener("change", redraw);
  still.addEventListener("change", redraw);
  fit(false);

  return {
    show(room) {
      // 앞의 방을 버린다. 색을 칠하는 재료는 함께 쓰므로 그대로 둔다.
      world.traverse((n) => { if (n.userData.own) (n as THREE.Mesh).geometry.dispose(); });
      world.clear();
      typing = [];
      if (room) {
        const built = buildRoom(room.seats, room.look, (ai: Ai) => css(`--${ai}`));
        world.add(built.group);
        typing = built.typing;
      }
      redraw();
    },
    refresh: redraw,
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      controls.dispose();
      still.removeEventListener("change", redraw);
      renderer.dispose();
    },
  };
}
