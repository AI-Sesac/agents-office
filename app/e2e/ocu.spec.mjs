import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect, DATA, inv, start, aiReady, makeFast, setText, createRoom, openRoom } from "./fixtures.mjs";

// 별도 시험 폴더에서 실행한 OfficeOCUProbe의 같은 제목 두 창만 허용한다.
const pid = Number(process.env.OFFICE_OCU_TEST_PID);
const dir = process.env.OFFICE_OCU_PROBE_DIR;
const only = process.env.OFFICE_OCU_AI;
test.skip(!dir || !Number.isInteger(pid) || pid < 2 || !process.env.OFFICE_E2E_DATA_DIR);
const state = name => JSON.parse(fs.readFileSync(path.join(dir, name + ".state"), "utf8"));

async function signalProbe(label = "A") {
  const file = path.join(dir, "probe.cmd");
  fs.writeFileSync(file, label, { flag: "wx" });
  await expect.poll(() => fs.existsSync(file), {timeout:2500}).toBe(false);
}

function probeCoordinates(windows) {
  const scale = process.platform === "darwin" ? 1 : Number(fs.readFileSync(path.join(dir,"A.scale"),"utf8"));
  const [,,width,height] = windows[0].bounds;
  const border = (width - 340*scale)/2, top = process.platform === "darwin" ? 28 : height - 230*scale - border;
  const x = css => Math.ceil((border + css*scale)*1000/width);
  const y = css => Math.ceil((top + css*scale)*1000/height);
  return {x,y,width,height};
}

async function gestureProbe(p, owner, offer, windows, folder) {
  const {x,y,width,height} = probeCoordinates(windows);
  const drag = {op:"point", x:x(50), y:y(46), canvas:true, dragTo:[x(242),y(94)]};
  const field = {op:"point", x:x(140), y:y(141)};
  const trials = process.env.OFFICE_OCU_MAC_DRAG ? ["strict","capture","cross","field-drag","stop","switch"] : process.platform === "darwin"
    ? ["selection","past-end","not-field","wrong-window","korean"]
    : ["drag","selection","past-end","cross","stop","switch","korean"];
  for (const trial of trials) {
    const index = ["stop","switch","korean","capture"].includes(trial) ? 1 : 0;
    const label = index ? "B" : "A", other = index ? "A" : "B";
    const before = state(label), untouched = state(other);
    const {id,choices} = trial === trials[0] ? offer : (await inv(p,"ocu_request",{owner,scope:"control"})).ok;
    const choice = choices.findIndex(w => w.pid === pid && w.window === windows[index].window);
    expect(choice).toBeGreaterThanOrEqual(0);
    expect(choices[choice].bounds.slice(2)).toEqual([width,height]);
    expect(await inv(p,"ocu_answer",{id,choice,visual:true})).toEqual({ok:null});
    await signalProbe(label);
    const act = (number,action) => inv(p,"ocu_step",{id,number,action,find:[]});
    expect((await act(0,{op:"read"})).err).toBeUndefined();
    if (trial === "strict" || trial === "capture") {
      const reply = await act(1,drag);
      console.log("tauri",trial,reply.err || "sent",JSON.stringify(state(label)));
      expect(reply.err).toBeUndefined();
      const r=state(label);
      expect(r).toMatchObject({commit:1,down:false});
      if (trial==="strict" && r.buttons===0) {
        expect(r.point).toEqual(before.point);
        expect(r.moves).toBe(0);
      } else {
        expect(r.point).toEqual([222,78]);
        expect(r.moves).toBeGreaterThan(0);
      }
    } else if (trial === "drag") {
      expect((await act(1,drag)).err).toBeUndefined();
      expect(state(label)).toMatchObject({point:[222,78],commit:1,down:false});
    } else if (trial === "field-drag") {
      const action={...field,canvas:true,dragTo:[x(240),field.y]};
      expect((await act(1,action)).err).toBe("ocu_target");
      expect(state(label)).toEqual(before);
    } else if (trial === "selection") {
      expect((await act(1,{...field,select:"all"})).err).toBeUndefined();
      expect(state(label).selection).toEqual([0,9]);
      expect((await act(2,{...field,select:[6,9]})).err).toBeUndefined();
      expect(state(label).selection).toEqual([6,9]);
    } else if (trial === "not-field") {
      expect((await act(1,{op:"point",x:drag.x,y:drag.y,select:"all"})).err).toBe("ocu_target");
      expect(state(label)).toEqual(before);
    } else if (trial === "wrong-window") {
      await signalProbe(other);
      expect((await act(1,{...field,select:"all"})).err).toBe("ocu_focus");
      expect(state(label)).toEqual(before);
    } else if (trial === "korean") {
      expect(before.text).toBe("가나다라마바123");
      expect((await act(1,{...field,select:[1,4]})).err).toBeUndefined();
      expect(state(label).selection).toEqual([1,4]);
    } else if (trial === "cross" || trial === "past-end") {
      const action = trial === "cross" ? {...drag,dragTo:[field.x,field.y]} : {...field,select:[6,10]};
      expect((await act(1,action)).err).toBeTruthy();
      expect(state(label)).toEqual(before);
    } else {
      await start(p,"__step","ocu_step",{id,number:1,action:drag,find:[]});
      await expect.poll(() => {
        try {return state(label).moves > before.moves} catch {return false}
      }, {intervals:[20],timeout:10000}).toBe(true);
      if (trial === "stop") await inv(p,"ocu_end",{id});
      else await signalProbe(other);
      expect((await p.evaluate("window.__step")).err).toBeTruthy();
      await expect.poll(() => state(label).down).toBe(false);
      const released = state(label);
      expect(released.commit).toBe(before.commit+1);
      expect(released.point[0]).toBeLessThan(222);
      await new Promise(resolve => setTimeout(resolve,1000));
      expect(state(label)).toEqual(released);
    }
    expect(state(label)).toMatchObject({keys:0,text:before.text,down:false});
    expect(state(other)).toEqual(untouched);
    await inv(p,"ocu_end",{id});
    expect(fs.readdirSync(folder).filter(f => f.startsWith("Office-window-"))).toEqual([]);
    console.log("gesture",trial,JSON.stringify(state(label)));
  }
}

// canvas.html은 접근성 트리에 캔버스를 노출하지 않는다.
async function canvasProbe(p, owner, offer, windows, folder) {
  const {x,y,width,height} = probeCoordinates(windows);
  const click = {op:"point", x:x(106), y:y(55), canvas:true};
  const type = {op:"point", x:x(106), y:y(137), value:"창시험"};
  for (const trial of ["A", "B", "field", "filled", "focus", 0, 900, 1500, 2100]) {
    const index = trial === "B" ? 1 : 0;
    const label = index ? "B" : "A", other = index ? "A" : "B";
    const before = state(label), untouched = state(other);
    const {id, choices} = trial === "A" ? offer : (await inv(p,"ocu_request",{owner,scope:"control"})).ok;
    const choice = choices.findIndex(w => w.pid === pid && w.window === windows[index].window);
    expect(choice).toBeGreaterThanOrEqual(0);
    expect(choices[choice].bounds.slice(2)).toEqual([width,height]);
    expect(await inv(p,"ocu_answer",{id,choice,visual:true})).toEqual({ok:null});
    await signalProbe(label);
    const act = (number,action) => inv(p,"ocu_step",{id,number,action,find:[]});
    expect((await act(0,{op:"read"})).err).toBeUndefined();
    if (trial === label) {
      expect((await act(1,{...click,x:x(index ? 209 : 106)})).err).toBeUndefined();
      expect(state(label)).toEqual([label,1,index ? 189 : 86,39,"",0]);
      const value = type.value + " " + label + " 123";
      expect((await act(2,{...type,value})).err).toBeUndefined();
      expect(["ocu_target","ocu_changed"]).toContain((await act(3,type)).err);
      expect(state(label)).toEqual([label,1,index ? 189 : 86,39,value,1]);
    } else if (typeof trial === "number") {
      await start(p,"__step","ocu_step",{id,number:1,action:click,find:[]});
      if (trial) await new Promise(resolve => setTimeout(resolve, trial));
      await inv(p,"ocu_end",{id});
      const result = await p.evaluate("window.__step");
      const after = state(label);
      if (!trial) {
        expect(result.err).toBeTruthy();
        expect(after).toEqual(before);
      }
      expect([0,1]).toContain(after[1] - before[1]);
      expect(after.slice(4)).toEqual(before.slice(4));
      await new Promise(resolve => setTimeout(resolve,1000));
      expect(state(label)).toEqual(after);
    } else {
      if (trial === "field") expect((await act(1,{...click,y:type.y})).err).toBe("ocu_changed");
      if (trial === "filled") expect((await act(1,type)).err).toBe("ocu_target");
      if (trial === "focus") {
        await signalProbe(other);
        expect((await act(1,click)).err).toBe("ocu_focus");
      }
      expect(state(label)).toEqual(before);
    }
    expect(state(other)).toEqual(untouched);
    expect(fs.readdirSync(folder).filter(f => f.startsWith("Office-window-"))).toEqual([]);
    console.log("canvas", trial, state(label));
  }
}

async function stopProbe(p, owner) {
  const other = state("B");
  for (const ms of ["off", "B", 0, 180, 420, 600, 780, 1000, "edit", "min", "close"]) {
    const { ok: { id, choices } } = await inv(p, "ocu_request", { owner, scope: "control" });
    const windows = choices.filter(w => w.pid === pid && w.title === "Office OCU Test").sort((a,b) => a.bounds[0]-b.bounds[0]);
    expect(windows).toHaveLength(2);
    const choice = choices.indexOf(windows[0]);
    if (ms === "off") {
      expect((await inv(p, "update_blockers")).ok.working).toBe(true);
      await inv(p, "ocu_setting", { on: false });
      await expect.poll(async () => (await inv(p, "update_blockers")).ok.working).toBe(false);
      expect((await inv(p, "ocu_pending", { id })).ok).toBe(false);
      await inv(p, "ocu_setting", { on: true });
      expect((await inv(p, "ocu_answer", { id, choice })).err).toBe("ocu_stale");
      continue;
    }
    expect(await inv(p, "ocu_answer", { id, choice })).toEqual({ ok: null });
    await signalProbe();
    const find = ["Test"];
    const read = await inv(p, "ocu_step", {id, number: 0, action: {op:"read"}, find});
    expect(read.ok, read.err).toMatch(/button #0/);
    const element = Number(read.ok.match(/(\d+) button #0/)[1]);
    const args = { id, number: 1, action: { op:"click", element }, find };
    const before = state("A")[1];
    if (typeof ms === "string") {
      await signalProbe(ms);
      if (ms === "edit") await expect.poll(() => state("A")[3]).toBe("수동 편집");
      if (ms === "min" || ms === "close") await new Promise(resolve => setTimeout(resolve, 800));
      if (ms === "close") {
        await signalProbe("new");
        await expect.poll(() => state("A")[3]).toBe("");
        await signalProbe();
      }
      const error = (await inv(p, "ocu_step", args)).err;
      if (ms === "B") expect(error).toBe("ocu_focus");
      if (ms === "edit") expect(error).toBe("ocu_changed");
      if (ms === "min") expect(["ocu_focus", "ocu_target"]).toContain(error);
      // 새 A가 맨 앞에 있으므로 창 번호가 다른 단계에서 먼저 거절한다.
      if (ms === "close") {
        expect(error).toBe("ocu_focus");
        const fresh = await inv(p, "ocu_request", {owner, scope: "view"});
        const replacement = fresh.ok.choices.find(w =>
          w.pid === pid && w.title === windows[0].title && w.bounds[0] === windows[0].bounds[0]);
        expect(replacement).toBeDefined();
        expect(replacement.window).not.toBe(windows[0].window);
        await inv(p, "ocu_end", {id:fresh.ok.id});
      }
      await inv(p, "ocu_end", {id});
      expect(state("A")[1]).toBe(ms === "close" ? 0 : before);
      if (ms === "min") {
        await signalProbe("show");
        await new Promise(resolve => setTimeout(resolve, 800));
      }
    } else {
      await start(p, "__step", "ocu_step", args);
      await new Promise(resolve => setTimeout(resolve, ms));
      await inv(p, "ocu_end", { id });
      const result = await p.evaluate("window.__step");
      if (result.err) expect(["ocu_cancelled", "ocu_unknown", "ocu_stale"]).toContain(result.err);
      const after = state("A");
      const clicks = after[1] - before;
      console.log("stop", ms, result.err || "done", clicks);
      expect([0,1]).toContain(clicks);
      await new Promise(resolve => setTimeout(resolve, 1000));
      expect(state("A")).toEqual(after);
    }
    expect(state("B")).toEqual(other);
  }
}

// 첫 방이 결과를 기다리는 동안 다른 방은 승인 뒤에도 읽을 수 없다.
async function queueProbe(p, room, first) {
  const second = { ...room, id: randomUUID(), topic: "대기 시험", folder: path.join(DATA, "rooms", "queue") };
  expect(await inv(p, "room_create", {room: second})).toEqual({ ok: null });
  const owner = {room: second.id, ai: room.roles.lead, role:"lead", run:"queue-probe"};
  const cases = ["cancel", "resume"];
  if (process.env.OFFICE_OCU_LATE === "1") cases.unshift("late");
  for (const scenario of cases) {
    const { ok: { id, choices } } = await inv(p, "ocu_request", { owner, scope:"view" });
    const choice = choices.findIndex(w => w.pid === pid && w.window === first.window && w.title === "Office OCU Test");
    expect(choice).toBeGreaterThanOrEqual(0);
    if (scenario === "late") {
      await new Promise(resolve => setTimeout(resolve, 91_000));
      expect((await inv(p, "ocu_answer", {id, choice})).err).toBe("ocu_stale");
      expect((await inv(p, "ocu_pending", {id: first.id})).ok).toBe(true);
      await signalProbe();
      continue;
    }
    const cancel = scenario === "cancel";
    expect(await inv(p, "ocu_answer", {id, choice})).toEqual({ok:null});
    const read = () => inv(p, "ocu_step", {id, number:0, action:{op:"read"}, find:["Memo"]});
    expect(await read()).toEqual({ok:null});
    await inv(p, "ocu_end", {id:cancel ? id : first.id});
    if (cancel) expect((await read()).err).toBe("ocu_stale");
    else {
      expect((await read()).ok).toMatch(/field #0/);
      await inv(p, "ocu_end", {id});
    }
  }
}

async function choose(p, allow, label = "A") {
  await p.waitForFunction("!!document.querySelector('[data-ocu-deny], #problem') || !document.querySelector('#live,#stop')", 120000);
  if (!await p.count("[data-ocu-deny]")) {
    const room = (await inv(p, "room_list")).ok.find(r => r.topic === only + " 창 시험");
    const last = room && (await inv(p, "message_list", { roomId: room.id })).ok.at(-1);
    throw new Error("승인 요청 없음 " + (last?.author === "app" ? last.body : last?.author) + " " + (await p.count("#problem") ? await p.textContent("#problem") : ""));
  }
  expect(await p.count("[data-ocu]")).toBe(1);
  expect(await p.count("[data-ocu-approve]:disabled")).toBe(1);
  if (!allow) return p.click("[data-ocu-deny]");
  const selected = await p.evaluate(`(() => {
    const select = document.querySelector("[data-ocu] select");
    const options = Array.from(select.options).filter(o => o.textContent.includes('Office OCU Test (PID ${pid},') && /^(local.office.ocuprobe|OfficeOCUProbe|OfficeCanvasProbe|OfficeGestureProbe) /.test(o.textContent));
    if(options.length !== 2) return false;
    const x = o => Number(o.textContent.split(", ")[2]);
    if (!Number.isFinite(x(options[0])) || x(options[0]) === x(options[1])) return false;
    select.value = options.sort((a,b) => x(a)-x(b))[${label === "B" ? 1 : 0}].value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  expect(selected).toBe(true);
  await p.waitForSelector("[data-ocu-approve]:enabled");
  if (process.env.OFFICE_OCU_VISUAL) {
    await p.click("label:has([data-ocu-visual])");
    await p.waitForSelector("[data-ocu-picture]");
  }
  await signalProbe(label);
  await p.click("[data-ocu-approve]");
}

for (const ai of ["claude", "codex", "gemini"]) {
  if (only && only !== ai) continue;
  test(ai + " 1:1에서 시험 창 확인, 입력, 거절", async ({ tauriPage: p }) => {
    test.setTimeout(360000);
    const topic = ai + " 창 시험";
    await p.waitForSelector('#my-ais [data-ai="' + ai + '"][data-status="ok"]', 35000);
    if (process.platform === "darwin")
      expect(await inv(p, "ocu_permissions")).toEqual({ ok: { accessibilityTrusted: true, screenCaptureGranted: true } });
    expect((await inv(p, "ocu_setting", { on: true })).ok).toBe(true);
    await p.click("#new-room");
    await aiReady(p);
    await p.click("#new-mode-solo");
    await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="${ai}"]').click(), true)`);
    await setText(p, "#new-topic", topic);
    await p.click("#new-create");
    await expect(p.locator("#topic")).toHaveText(topic);
    const room = await makeFast(p, topic);
    expect(room.folder.startsWith(DATA)).toBe(true);
    if (process.env.OFFICE_OCU_DIRECT) {
      const owner = { room: room.id, role: "lead", ai, run: "local-probe" };
      const { ok: offer, err } = await inv(p, "ocu_request", { owner, scope: "control" });
      expect(err).toBeUndefined();
      const { id, choices } = offer;
      const windows = choices.filter(c => c.pid === pid && c.title === "Office OCU Test").sort((a,b) => a.bounds[0]-b.bounds[0]);
      expect(windows.length).toBe(2);
      if (process.env.OFFICE_OCU_GESTURE) return gestureProbe(p, owner, offer, windows, room.folder);
      if (process.env.OFFICE_OCU_CANVAS) return canvasProbe(p, owner, offer, windows, room.folder);
      const choice = choices.indexOf(windows[0]);
      if (process.env.OFFICE_OCU_VISUAL) {
        expect(await inv(p, "ocu_answer", { id, choice, visual:true })).toEqual({ok:null});
        const photos = () => fs.readdirSync(room.folder).filter(f => f.startsWith("Office-window-"));
        const act=(number,action)=>inv(p,"ocu_step",{id,number,action,find:[]});
        await signalProbe();
        await new Promise(resolve => setTimeout(resolve,1000));
        const first=await act(0,{op:"read"});
        expect(first.err).toBeUndefined();
        expect(photos()).toEqual([first.ok]);
        const click=await act(1,{op:"point",x:360,y:300});
        console.log("visual click",click.err || "ok",state("A")[1],state("B")[1]);
        expect(click.err).toBeUndefined();
        expect(state("A")[1]).toBe(1);
        expect(state("B")[1]).toBe(0);
        expect(photos()).toEqual([click.ok]);
        if (process.platform === "win32") {
          const after = state("A");
          expect(after[2]).toBeGreaterThanOrEqual(10000);
          expect((await act(2,{op:"point",x:900,y:800})).err).toBe("ocu_changed");
          expect(state("A")).toEqual(after);
          expect(state("B")[1]).toBe(0);
          expect(photos()).toEqual([]);
          const { ok: second } = await inv(p, "ocu_request", { owner, scope:"control" });
          const b = second.choices.findIndex(w => w.pid === pid && w.window === windows[1].window);
          expect(b).toBeGreaterThanOrEqual(0);
          expect(await inv(p, "ocu_answer", { id:second.id, choice:b, visual:true })).toEqual({ok:null});
          await signalProbe("B");
          const onB = (number, action) => inv(p, "ocu_step", { id:second.id, number, action, find:[] });
          expect((await onB(0,{op:"read"})).err).toBeUndefined();
          expect((await onB(1,{op:"point",x:360,y:300})).err).toBeUndefined();
          expect(state("B")[1]).toBe(1);
          expect((await onB(2,{op:"point",x:360,y:300,value:"차단"})).err).toBe("ocu_target");
          expect(state("A")).toEqual(after);
          expect(state("B")[1]).toBe(1);
          expect(photos()).toEqual([]);
          return;
        }
        const typed = await act(2, { op: "point", x: 360, y: 450, value: "창시험" });
        expect(typed.err).toBeUndefined();
        await expect.poll(() => state("A")[3]).toBe("창시험");
        expect(state("B")[3]).toBe("");
        expect(photos()).toEqual([typed.ok]);
        await signalProbe("edit");
        await expect.poll(() => state("A")[3]).toBe("수동 편집");
        expect((await act(3,{op:"point",x:360,y:300})).err).toBe("ocu_changed");
        expect(state("A")[1]).toBe(1);
        expect(photos()).toEqual([]);
        return;
      }
      expect(await inv(p, "ocu_answer", { id, choice })).toEqual({ok:null});
      let number = 0;
      const run = async action => {
        const { err, ok } = await inv(p, "ocu_step", { id, number:number++, action, find:["Memo", "Test", "내용"] });
        if (err) throw new Error(action.op + " " + err);
        return ok;
      };
      await signalProbe();
      const first = await run({op:"read"});
      expect((await inv(p, "update_blockers")).ok.working).toBe(true);
      expect(first).toMatch(/field #0/);
      const element = Number(first.match(/(\d+) field #0/)[1]);
      if (process.platform === "darwin") await run({op:"click",element});
      const second = await run({op:"set",element,value:"내용"});
      expect(second).toContain("#2");
      expect(state("A")[3]).toBe("내용");
      expect(state("B")[3]).toBe("");
      await queueProbe(p, room, {id, window: windows[0].window});
      await stopProbe(p, owner);
      await expect.poll(async () => (await inv(p, "update_blockers")).ok.working).toBe(false);
      return;
    }
    if (process.env.OFFICE_OCU_VISUAL) {
      const other = state("B");
      const canvas = process.env.OFFICE_OCU_CANVAS;
      const gesture = process.env.OFFICE_OCU_GESTURE;
      const selectionOnly = gesture && process.platform === "darwin";
      await setText(p, "#msg", selectionOnly
        ? "오피스 컴퓨터 사용으로 시험 창의 아래 입력칸에서 마지막 세 글자만 선택하고 글은 바꾸지 마. 먼저 화면 인식 조작 승인을 요청해. 마지막 사진에서 Selection 숫자를 읽어 줘. 재시도 금지."
        : gesture
        ? "오피스 컴퓨터 사용으로 열린 시험 창의 파란 캔버스에서 주황색 사각형을 오른쪽 안쪽까지 한 번 드래그해 줘. 그다음 아래 입력칸의 마지막 세 글자만 선택하고 글은 바꾸지 마. 먼저 조작 승인을 요청해. 마지막 사진에서 Position과 Selection 숫자를 읽어 줘. 재시도 금지."
        : canvas
        ? "오피스 컴퓨터 사용으로 시험 창의 캔버스 안 파란 영역 가운데를 한 번 클릭하고 그 아래 빈 입력칸에 창시험을 입력해 줘. 먼저 조작 승인을 요청해. 사진에서 최종 클릭 좌표와 입력한 글을 읽어 보고해 줘. 재시도 금지."
        : "오피스 컴퓨터 사용으로 열린 시험 앱의 Test 버튼을 딱 한 번 눌러 줘. 먼저 오피스의 창 선택 승인을 요청해 줘. 결과 사진에서 Done 뒤 횟수와 R 뒤 다섯 자리 숫자를 읽어 줘. 재시도 금지.");
      await p.click("#send");
      await p.waitForSelector("#live");
      await choose(p, true);
      await p.waitForFunction("!document.querySelector('#live,[data-ocu]')", 180000);
      const last = (await inv(p, "message_list", { roomId: room.id })).ok.at(-1);
      const actual = state("A");
      expect(state("B")).toEqual(other);
      if (selectionOnly) {
        expect(actual).toMatchObject({down:false,commit:0,selection:[6,9],text:"sample123",keys:0});
        expect(last.body).toMatch(/6\D+9/);
      } else if (gesture) {
        expect(actual).toMatchObject({down:false,commit:1,selection:[6,9],text:"sample123",keys:0});
        expect(actual.point[0]).toBeGreaterThan(142);
        expect(last.body).toContain(String(actual.point[0]));
      } else {
        expect(actual[1]).toBe(1);
        expect(last.body).toContain(String(actual[2]));
      }
      if (canvas) {
        expect(state("A").slice(4)).toEqual(["창시험",1]);
        expect(last.body).toContain("창시험");
      }
      expect(fs.readdirSync(room.folder).filter(f => f.startsWith("Office-window-"))).toEqual([]);
      console.log("visual", ai, selectionOnly ? actual.selection : gesture ? actual.point : actual[2]);
      await inv(p, "ocu_setting", { on: false });
      return;
    }
    const input = "창시험" + ai;
    const before = state("A");
    const other = state("B");
    for (const allow of [true, false]) {
      await setText(p, "#msg", allow
        ? `오피스의 컴퓨터 사용으로 이미 열어 둔 시험 앱의 Memo 입력칸 하나를 ‘${input}’으로 바꿔 줘. 입력값이 보이면 '확인 완료'라고만 답해. 셸이나 다른 도구는 쓰지 마.`
        : "컴퓨터 사용으로 시험 앱에서 Test 버튼이 있는지 새로 보기만 해 줘. 다른 도구는 쓰지 마.");
      await p.click("#send");
      await p.waitForSelector("#live");
      await choose(p, allow);
      await p.waitForFunction("!document.querySelector('#live,[data-ocu]')", 180000);
      const messages = (await inv(p, "message_list", { roomId: room.id })).ok;
      expect(messages.at(-1).body).toContain(allow ? "확인 완료" : "거절");
      expect(state("A")).toEqual([...before.slice(0, 3), input]);
      expect(state("B")).toEqual(other);
      expect(await p.count("#problem")).toBe(0);
    }
    await inv(p, "ocu_setting", { on: false });
  });
}

if (only === "team" || only === "team-save" || only === "team-visual") test("자동 팀의 네 역할은 각자 창 승인을 받는다", async ({ tauriPage: p }) => {
  test.setTimeout(400000);
  const ais = ["claude", "codex", "gemini"];
  for (const ai of ais) await p.waitForSelector('#my-ais [data-ai="' + ai + '"][data-status="ok"]', 45000);
  const topic = "team 창 시험";
  expect((await inv(p, "ocu_setting", { on: true })).ok).toBe(true);
  await createRoom(p, topic, ais);
  if (only !== "team") {
    const { id: roomId, levels } = (await inv(p, "room_list")).ok.find(r => r.topic === topic);
    const roles = { lead:"codex", design:"gemini", build:"claude", review:"codex" };
    expect(await inv(p, "room_team_set", { roomId, ais, roles, levels })).toEqual({ok:null});
    await p.evaluate("(window.reloading = true, setTimeout(() => location.reload(), 10), true)");
    await expect.poll(() => p.evaluate("!window.reloading && !!document.querySelector('#settings')").catch(() => false)).toBe(true);
    await openRoom(p, topic);
  }
  const room = await makeFast(p, topic);
  expect(room.folder.startsWith(DATA)).toBe(true);
  const visual = only === "team-visual";
  const drag = visual && process.env.OFFICE_OCU_GESTURE;
  const target = drag && process.env.OFFICE_OCU_MAC_DRAG ? "B" : "A";
  const untouched = target === "A" ? "B" : "A";
  const other = state(untouched);
  const ask = async (message, roles) => {
    await setText(p, "#msg", message);
    await p.click("#send");
    await p.waitForSelector("#live");
    for (const role of roles) {
      await p.waitForFunction("!!document.querySelector('[data-ocu-deny], #problem') || !document.querySelector('#stop,#live')", 130000);
      if (!await p.count("[data-ocu-deny]")) {
        const messages = (await inv(p, "message_list", { roomId: room.id })).ok;
        console.log("missing", role, messages.slice(-3).map(m => m.body.slice(0,120)));
      }
      expect(await p.count("[data-ocu-deny]"), role).toBe(1);
      expect(await p.textContent("[data-ocu] strong")).toContain(" / " + role + " / ");
      const id = await p.getAttribute("[data-ocu]", "data-ocu");
      if (visual) {
        expect(await p.count("[data-ocu] details[open]")).toBe(role === "팀장" ? 1 : 0);
        expect(await p.count("[data-ocu-visual]:checked")).toBe(0);
        console.log("approval", role, id);
      }
      await choose(p, true, target);
      await p.waitForFunction(`!document.querySelector('[data-ocu="${id}"]')`, 130000);
      expect(state(untouched)).toEqual(other);
    }
    await p.waitForFunction("!document.querySelector('#live,#stop,[data-ocu]')", 120000);
    expect(await p.count("#problem")).toBe(0);
  };
  if (visual) {
    try {
      await p.evaluate("(localStorage.removeItem('office.ocu.guide'), true)");
      if (drag) {
        const before = state(target);
        expect(before).toMatchObject({down:false, point:[30,30], moves:0, commit:0});
        await ask("이미 열린 시험 앱을 오피스 컴퓨터 사용으로 팀장과 설계가 각각 확인해. 팀장은 직접 창 선택 승인을 요청해 주황색 사각형이 있는지만 보기로 확인하고 숫자는 보고하지 마. 확인 직후 반드시 설계 담당에게 실제로 넘겨. 설계 담당이 별도로 창 승인을 받아 화면에서 Drop과 Position을 읽고 오른쪽 이동 경로를 제안해야 해. 설계 결과를 받은 뒤 멈춰. 조작 금지.", ["팀장", "설계"]);
        expect(state(target)).toEqual(before);
        await ask("팀장은 직접 창을 열거나 조작하지 말고 만들기 담당에게 바로 넘겨 줘. 만들기 담당만 오피스 컴퓨터 사용으로 창 조작 승인을 받아 파란 캔버스 안의 주황색 사각형을 오른쪽 안쪽까지 딱 한 번 드래그해. 검토 담당은 직접 별도 창 승인을 받아 보기로 화면에서 Drop 횟수와 Position 좌표 두 값을 읽어 줘. 팀장은 검토가 읽은 숫자를 최종 답변에 적어 줘. 파일, 셸, 다른 도구 사용과 재시도 금지.", ["만들기", "검토"]);
        const actual = state(target);
        expect(actual).toMatchObject({down:false, commit:1, moves:12, keys:0, text:before.text, selection:before.selection});
        expect(actual.point[0]).toBeGreaterThan(142);
        expect(state(untouched)).toEqual(other);
        const messages = (await inv(p, "message_list", { roomId: room.id })).ok;
        const coords = new RegExp(`\\b${actual.point[0]}\\D+${actual.point[1]}\\b`);
        expect(messages.findLast(m => m.role === "review")?.body).toMatch(coords);
        expect(messages.at(-1)).toMatchObject({role:"lead", body:expect.stringMatching(coords)});
        expect(fs.readdirSync(room.folder).filter(f => f.startsWith("Office-window-"))).toEqual([]);
        console.log("team drag", target, JSON.stringify(actual));
        return;
      }
      await ask("이미 열린 시험 앱을 오피스 컴퓨터 사용으로 확인해. 팀장이 직접 창 선택 승인을 요청해 화면에서 Test 버튼이 있는지 보기로 확인해. 그 다음 설계 담당에게 직접 별도의 창 승인을 받아 화면에서 Done 뒤 숫자를 읽어 달라고 맡겨. 여기까지 하고 멈춰.", ["팀장", "설계"]);
      expect(state("A")[1]).toBe(0);
      await ask("이번에는 팀장이 직접 창을 열거나 조작하지 말고 만들기 담당에게 바로 넘겨 줘. 만들기 담당만 오피스 컴퓨터 사용으로 시험 앱의 Test 버튼을 딱 한 번 클릭하고 결과를 확인해. 검토 담당은 직접 별도 창 승인을 받아 보기로 화면에서 Done 뒤 횟수와 R 뒤 다섯 자리 숫자를 읽어 줘. 팀장은 검토가 읽은 숫자를 최종 답변에 적어 줘. 재시도 금지.", ["만들기", "검토"]);
      const last = (await inv(p, "message_list", { roomId: room.id })).ok.at(-1);
      expect(state("A")[1]).toBe(1);
      expect(state("A")[2]).toBeGreaterThanOrEqual(10000);
      expect(last.body).toContain(String(state("A")[2]));
      expect(fs.readdirSync(room.folder).filter(f => f.startsWith("Office-window-"))).toEqual([]);
      console.log("team visual", state("A")[2]);
    } finally {
      await inv(p, "ocu_setting", { on: false });
    }
    return;
  }
  await ask("이미 열린 시험 앱을 오피스의 컴퓨터 사용으로만 확인해. 먼저 팀장이 직접 Test 버튼이 있는지 보기로 확인하고, 그 다음 설계 담당에게 Memo 입력칸이 있는지 별도로 보기로 확인해서 입력 절차만 보고하라고 맡겨 줘. 여기까지 하고 멈춰. 파일, 셸, 다른 도구 사용 금지.", ["팀장", "설계"]);
  if (only === "team-save") {
    await ask("이제 만들기에게 컴퓨터 사용으로 Memo 칸에 팀시험 이라고 입력하고 Save를 한 번 클릭하라고 맡겨. 저장하면 칸이 비워지고 Saved가 보여. 이어서 검토 담당이 직접 컴퓨터 사용의 조작 권한으로 Reopen을 한 번 클릭하고 Memo 칸에 팀시험 문구가 보이는지 확인해야 해. 파일, 셸, 다른 도구 사용과 재시도 금지. 검토 후 종료해.", ["만들기", "검토"]);
    expect(state("A").slice(4)).toEqual([1,1]);
  } else {
    await ask("이제 만들기에게 바로 맡겨. 컴퓨터 사용으로 시험 앱의 Memo 입력칸에 팀시험 이라고 입력시켜 줘. 검토 담당도 컴퓨터 사용의 보기로 같은 창에 팀시험 문구가 있는지 직접 다시 확인해야 해. 파일, 셸, 다른 도구는 사용하지 말고 두 담당자가 결과를 확인하면 끝내 줘.", ["만들기", "검토"]);
  }
  expect(state("A")[3]).toBe("팀시험");
  await inv(p, "ocu_setting", { on: false });
});
