import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import * as THREE from "three";

type Line = { runId: string; line: string };
type Lab = { lines: Record<string, { t: number; line: string }[]>; gl: { version: string; center: number[] } | null; invoke: typeof invoke };
const lab: Lab = { lines: {}, gl: null, invoke };
(window as unknown as { __lab: Lab }).__lab = lab;
const subs = new Set<(l: Line) => void>();
// 브라우저 모드(Tauri 없음)에서는 listen이 실패한다. 화면은 그대로 떠야 한다.
listen<Line>("cli-line", (e) => {
  (lab.lines[e.payload.runId] ??= []).push({ t: performance.now(), line: e.payload.line });
  subs.forEach((f) => f(e.payload));
}).catch(() => {});

export default function App() {
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState("대기");
  const [out, setOut] = useState("");
  const [picked, setPicked] = useState("");
  const [dropped, setDropped] = useState("");
  const [pasted, setPasted] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const f = (l: Line) => { if (l.runId === "ui") setOut((o) => o + l.line + "\n"); };
    subs.add(f);
    const un = listen<{ paths: string[] }>("tauri://drag-drop", (e) => setDropped(e.payload.paths.join("\n"))).catch(() => null);
    return () => { subs.delete(f); un.then((u) => u?.()); };
  }, []);

  useEffect(() => {
    const el = canvas.current!;
    const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(240, 160, false);
    renderer.setClearColor(0xf4f5f6);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(35, 240 / 160, 0.1, 100);
    cam.position.set(0, 0, 4);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
    const cube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), new THREE.MeshStandardMaterial({ color: 0xc2410c, flatShading: true }));
    cube.rotation.set(0.5, 0.6, 0);
    scene.add(cube);
    renderer.render(scene, cam);
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    gl.readPixels(gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    lab.gl = { version: String(gl.getParameter(gl.VERSION)), center: Array.from(px) };
    return () => renderer.dispose();
  }, []);

  async function send() {
    setOut(""); setStatus("작업 중");
    try { setStatus("끝 " + (await invoke<number>("run_cli", { runId: "ui", cmd: "cat", args: [], prompt: msg }))); }
    catch (e) { setStatus("오류 " + e); }
  }
  async function pick() {
    const p = await open({ multiple: true });
    setPicked(Array.isArray(p) ? p.join("\n") : (p ?? "취소"));
  }
  function onPaste(e: React.ClipboardEvent) {
    const f = Array.from(e.clipboardData.files)[0];
    setPasted(f ? `${f.type} ${f.size}` : "파일 없음");
  }

  return (
    <main style={{ font: "17px -apple-system", margin: 24 }}>
      <h1>실험실</h1>
      <textarea id="msg" aria-label="메시지" value={msg} onChange={(e) => setMsg(e.target.value)} style={{ width: "100%", height: 70, font: "inherit" }} />
      <div>
        <button id="send" onClick={send}>보내기</button>{" "}
        <button id="pick" onClick={pick}>파일 넣기</button>
      </div>
      <div id="status">{status}</div>
      <pre id="out" style={{ border: "1px solid #999", padding: 8, minHeight: 40, whiteSpace: "pre-wrap" }}>{out}</pre>
      <div>고른 파일: <span id="picked">{picked}</span></div>
      <div>놓은 파일: <span id="dropped">{dropped}</span></div>
      <div id="paste" tabIndex={0} onPaste={onPaste} style={{ border: "1px dashed #999", padding: 8, margin: "8px 0" }}>붙여넣기: <span id="pasted">{pasted}</span></div>
      <canvas id="gl" ref={canvas} width={240} height={160} />
    </main>
  );
}
