import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test, expect, DATA, inv, start, aiReady, makeFast, setText } from "./fixtures.mjs";

// 시험용 Flutter Release만 사용한다. 외부 창은 선택하지 않는다.
const mode = process.env.OFFICE_VISUAL_TEST;
const exe = process.env.OFFICE_FLUTTER_EXE;
const mac = process.platform === "darwin";
test.skip((!mac && process.platform !== "win32") || !exe || !mode || !process.env.OFFICE_E2E_DATA_DIR);
test("Flutter 창의 화면 인식 승인과 실제 조작", async ({ tauriPage: p }) => {
  test.setTimeout(290000);
  expect(path.basename(exe)).toBe(mac ? "office_flutter_probe" : "office_flutter_probe.exe");
  const drag = mac && (mode === "drag" || mode === "drag-claude");
  const ai = mode === "direct" || drag ? "claude" : mode;
  expect(["claude","codex","gemini"]).toContain(ai);
  await p.waitForSelector('#my-ais [data-ai="'+ai+'"][data-status="ok"]',35000);
  expect(await inv(p,"ocu_setting",{on:true})).toEqual({ok:true});
  await p.click("#new-room");
  await aiReady(p);
  await p.click("#new-mode-solo");
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="${ai}"]').click(), true)`);
  await setText(p,"#new-topic","화면 인식 시험");
  await p.click("#new-create");
  await expect(p.locator("#topic")).toHaveText("화면 인식 시험");
  const room = await makeFast(p,"화면 인식 시험");
  expect(room.folder.startsWith(DATA)).toBe(true);
  const photos = () => fs.readdirSync(room.folder).filter(f => f.startsWith("Office-window-"));
  const child = spawn(exe, [], { cwd: DATA, stdio:["ignore", mac ? "pipe" : "ignore", "ignore"] });
  let output = "";
  child.stdout?.on("data", chunk => { output += chunk; });
  const record = () => JSON.parse(mac ? output.trim().split("\n").at(-1) : fs.readFileSync(path.join(DATA,"flutter.state"),"utf8"));
  const focusProbe = async () => {
    if (!mac) return;
    expect(child.exitCode).toBeNull();
    const script = `ObjC.import('AppKit'); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${child.pid});
      if (ObjC.unwrap(app.bundleIdentifier) !== '${drag ? "com.example.officeFlutterGesture" : "com.example.officeFlutterProbe"}') throw Error('wrong app');
      app.activateWithOptions(2)`;
    execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", script]);
    await new Promise(resolve => setTimeout(resolve, 750));
  };
  try {
    await expect.poll(() => mac ? output.includes("\n") : fs.existsSync(path.join(DATA,"flutter.state"))).toBe(true);
    await new Promise(resolve => setTimeout(resolve,1800));
    expect(record()).toEqual(drag ? [false,0,0,100,72] : [0,0,""]);
    if (mode === "drag") {
      const owner = {room:room.id,role:"lead",ai,run:"drag"};
      for (const trial of ["full","header","stop","switch"]) {
        const {ok:{id,choices}}=await inv(p,"ocu_request",{owner,scope:"control"});
        const choice=choices.findIndex(w=>w.pid===child.pid && w.title==="office_flutter_probe");
        expect(choice).toBeGreaterThanOrEqual(0);
        expect(choices[choice].bounds.slice(2)).toEqual([800,628]);
        await focusProbe();
        expect(await inv(p,"ocu_answer",{id,choice,visual:true})).toEqual({ok:null});
        expect((await inv(p,"ocu_step",{id,number:0,action:{op:"read"},find:[]})).err).toBeUndefined();
        // AI 응답을 기다리는 동안 생기는 미세한 화면 차이도 검사한다.
        if (trial==="full") await new Promise(resolve=>setTimeout(resolve,5500));
        const before=record();
        const action={op:"point",x:Math.ceil(before[3]*1000/800),y:Math.ceil((before[4]+28)*1000/628),canvas:true,
          dragTo: trial === "header" ? [365,10] : trial === "full" ? [365,236] : [125,160]};
        await start(p,"__drag","ocu_step",{id,number:1,action,find:[]});
        if (trial === "stop" || trial === "switch") {
          await p.evaluate("(window.__dragResult=null,window.__drag.then(v=>window.__dragResult=v),true)");
          await expect.poll(async()=>record()[1]>before[1] || await p.evaluate("window.__dragResult"),
            {intervals:[15],timeout:15000}).toBe(true);
          if (trial === "stop") await inv(p,"ocu_end",{id});
          else {
            expect(await inv(p,"e2e_window",{action:"show"})).toEqual({ok:true});
            const front = execFileSync("/usr/bin/osascript", ["-l","JavaScript","-e",
              'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier'], {encoding:"utf8"});
            console.log("focus moved",Number(front)!==child.pid,record());
            expect(Number(front)).toBeGreaterThan(0);
            expect(Number(front)).not.toBe(child.pid);
          }
        }
        const reply=await p.evaluate("window.__drag");
        console.log("drag",trial,reply.err || "ok",record());
        if (trial === "full") {
          expect(reply.err).toBeUndefined();
          expect(record()).toEqual([false,12,1,292,120]);
        } else if (trial === "header") {
          expect(reply.err).toBe("ocu_denied");
          expect(record()).toEqual(before);
        } else {
          expect(reply.err).toBeTruthy();
          await expect.poll(()=>record()[0]).toBe(false);
          const end=record();
          expect(end[2]).toBe(before[2]+1);
          expect(end[3]).toBeGreaterThan(100);
          expect(end[3]).toBeLessThan(before[3]);
          await new Promise(resolve=>setTimeout(resolve,650));
          expect(record()).toEqual(end);
        }
        await inv(p,"ocu_end",{id});
        expect(photos()).toEqual([]);
      }
      return;
    }
    if (mode === "direct") {
      const owner = { room:room.id,role:"lead",ai,run:"visual" };
      const {ok:{id,choices}} = await inv(p,"ocu_request",{owner,scope:"control"});
      const choice=choices.findIndex(w=>w.pid===child.pid && w.title==="office_flutter_probe");
      expect(choice).toBeGreaterThanOrEqual(0);
      expect(choices[choice].bounds.slice(2)).toEqual(mac ? [800,628] : [1920,1080]);
      const step=(number,action)=>inv(p,"ocu_step",{id,number,action,find:["Test"]});
      if (mac) {
        await focusProbe();
        expect(await inv(p,"ocu_answer",{id,choice,visual:true})).toEqual({ok:null});
      } else {
        expect(await inv(p,"ocu_answer",{id,choice})).toEqual({ok:null});
        expect(await step(0,{op:"read"})).toEqual({err:"ocu_visual_offer"});
        expect(photos()).toEqual([]);
        expect(await inv(p,"ocu_answer",{id,choice:0})).toEqual({err:"ocu_denied"});
        expect(await inv(p,"ocu_answer",{id,choice:0,visual:true})).toEqual({ok:null});
      }
      for (const [n,act] of [{op:"read"},{op:"point",x:500,y:mac ? 103 : 101},{op:"point",x:60,y:mac ? 175 : 152,value:"창시험"}].entries()) {
        const reply = await step(n,act);
        console.log(n,reply.err || "captured",record());
        expect(reply.err).toBeUndefined();
        expect(photos()).toEqual([reply.ok]);
      }
      expect(record()).toEqual([1,expect.any(Number),"창시험"]);
      await inv(p,"ocu_end",{id});
    } else {
      await setText(p,"#msg",drag
        ? "오피스 컴퓨터 사용으로 화면 인식 조작 승인을 요청한 뒤 시험 창의 주황색 사각형을 파란 영역의 오른쪽 절반으로 한 번 드래그해. 사진에서 이동을 확인하고 재시도는 하지 마."
        : "오피스 컴퓨터 사용으로 열린 시험 앱의 Test 버튼을 딱 한 번 눌러 줘. 새 화면의 Done 뒤 횟수와 R 뒤 다섯 자리 숫자를 읽어 그대로 답해 줘. 먼저 오피스의 창 선택 승인을 요청해 줘. 오피스가 제공하는 사진으로 확인하고 재시도는 하지 마.");
      await p.click("#send");
      await p.waitForSelector("#live",15000);
      await p.waitForFunction("!!document.querySelector('[data-ocu-approve]') || !document.querySelector('#live,#stop')",90000);
      expect(await p.count("[data-ocu-approve]")).toBe(1);
      const option=await p.evaluate(`Array.from(document.querySelector('[data-ocu] select').options).find(o=>o.textContent.includes('office_flutter_probe (PID ${child.pid},'))?.value`);
      expect(option).toBeTruthy();
      await p.evaluate(`(() => {
        const select = document.querySelector('[data-ocu] select');
        select.value = ${JSON.stringify(option)};
        select.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
      })()`);
      if (mac) await p.click("label:has([data-ocu-visual])");
      else await p.click("[data-ocu-approve]");
      await p.waitForSelector("[data-ocu-picture]",20000);
      expect(photos()).toEqual([]);
      expect(await p.textContent("[data-ocu]")).toContain("보기와 조작");
      await focusProbe();
      await p.click("[data-ocu-picture]");
      await p.waitForFunction("!document.querySelector('#live,#stop,[data-ocu]')",160000);
      const last = (await inv(p,"message_list",{roomId:room.id})).ok.at(-1);
      console.log("result",record(),last.body.slice(0,140));
      if (drag) {
        expect(record().slice(0,3)).toEqual([false,12,1]);
        expect(record()[3]).toBeGreaterThan(400);
        expect(photos()).toEqual([]);
        return;
      }
      expect(record()[0]).toBe(1);
      expect(record()[1]).toBeGreaterThanOrEqual(10000);
      expect(last.body).toContain(String(record()[1]));
    }
    expect(photos()).toEqual([]);
  } finally {
    await inv(p,"ocu_setting",{on:false});
    if(child.exitCode===null) child.kill();
  }
});
