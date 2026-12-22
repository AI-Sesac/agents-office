import type { Backend } from "../backend";
import { refuseModel, type Catalog } from "../models";
import { apply, check, options, type Issue, type Known, type Option } from "../recommend";
import { AIS, ROLES, type Ai, type Role } from "../roles";
import type { Room } from "../rooms";
import { Stop, type Approval, type Lane, type Live, type Problem, type Route, type Scope, type Step } from "./types";

const isSolo = (room: Room) => room.mode === "solo";
const keyOf = (from: Ai, { ai, role, model }: Omit<Route, "from">) => `${from}>${ai}:${role}:${model}`;

/**
 * AI를 띄우기 직전의 확인. (docs/기술명세.md 4.4 "실행 직전 확인")
 * 쓸 수 없는 모델은 다른 것으로 조용히 바꾸지 않고, 까닭과 대안을 보여 사용자가 고른 뒤에만 바꾼다.
 * 다른 회사의 AI가 만든 글을 건네기 전에는 보내는 회사와 받는 회사를 보여 승인을 받는다. 승인은 그 작업(Scope)에서만 통한다.
 */
export function createGate(backend: Backend, { catalog, known, onChange, stopped, stopKey, laneOf, show }: {
  catalog: () => Promise<Catalog>;
  known: () => Known;
  onChange: (roomId: string, what: "live" | "log" | "models") => void;
  stopped: ReadonlySet<string>;
  stopKey: (roomId: string, role: Role) => string;
  laneOf: (role: Role) => Lane;
  show: (room: Room, role: Role, live: Live, change: Partial<Live>) => void;
}) {
  const waiting = new Map<string, { ask: Approval; done: (answer: Option | boolean) => void }>();
  // 확인을 받았지만 아직 저장하지 않은 역할. 자료 보내기까지 승인된 뒤에 저장한다.
  const dirty = new WeakMap<Room, Set<Role>>();

  type Question = Pick<Extract<Approval, { kind: "send" }>, "kind" | "routes"> | Pick<Extract<Approval, { kind: "model" }>, "kind" | "role" | "issue" | "options">;
  /** 사용자에게 묻고 답을 기다린다. 멈추면 거절로 끝난다. */
  async function question(room: Room, role: Role, live: Live, what: Question): Promise<Option | boolean> {
    const stop = stopKey(room.id, role);
    if (stopped.has(stop)) throw new Stop(null);
    const id = crypto.randomUUID();
    const answer = new Promise<Option | boolean>((done) => waiting.set(id, { ask: { ...what, id, roomId: room.id, lane: laneOf(role) }, done }));
    show(room, role, live, { asking: true });
    try {
      return await answer;
    } finally {
      waiting.delete(id);
      show(room, role, live, { asking: false });
      if (stopped.has(stop)) throw new Stop(null);
    }
  }

  const touch = (room: Room, ...roles: Role[]) => dirty.set(room, new Set([...(dirty.get(room) ?? []), ...roles]));
  /** 확인받은 대안을 방에 적용한다. room은 이 일을 하는 동안 쓰는 사본이라, 부르는 쪽의 다음 단계도 같은 배정을 쓰도록 그대로 고친다. */
  function use(room: Room, role: Role, live: Live, option: Option) {
    Object.assign(room, apply(room, role, option, isSolo(room)));
    touch(room, ...(isSolo(room) ? ROLES : [role]));
    live.ai = option.ai;
  }

  /** 바꾼 배정을 저장한다. 다른 줄이 그 사이에 바꾼 역할은 덮지 않는다. AI가 바뀐 역할의 이어가던 대화는 뒤쪽이 버린다. */
  async function commit(room: Room): Promise<void> {
    const roles = dirty.get(room);
    if (!roles) return;
    dirty.delete(room);
    const saved = (await backend.listRooms()).find((r) => r.id === room.id);
    if (!saved) return;
    const mix = <T,>(a: Partial<Record<Role, T>> | undefined, b: Partial<Record<Role, T>> | undefined) =>
      Object.fromEntries(ROLES.map((r) => [r, (roles.has(r) ? b : a)?.[r] ?? null])) as Record<Role, T>;
    await backend.setTeam(room.id, {
      ais: saved.ais, roles: mix(saved.roles, room.roles), levels: mix(saved.levels, room.levels), models: mix(saved.models, room.models), choice: room.choice ?? null,
    });
    onChange(room.id, "log");
  }

  const problemOf = (issue: Issue): Problem => {
    if (issue.reason === "offline") return known().statuses?.[issue.ai] === "verify" ? "verify" : "auth";
    return issue.reason === "limit" ? "limit" : "model";
  };

  /** 지금 띄울 수 있는 모델을 돌려준다. 쓸 수 없으면 대안을 묻는다. 거절하면 보류한다. */
  async function ready(room: Room, role: Role, live: Live): Promise<string> {
    for (let reloaded = false; ;) {
      const list = await catalog();
      const state = check(room, isSolo(room), role, list, known());
      if ("model" in state) return state.model;
      // 목록을 읽지 못했으면 한 번 더 읽어 본다.
      if (state.issue.reason === "list" && !reloaded) {
        reloaded = true;
        onChange(room.id, "models");
        continue;
      }
      const found = options(room, isSolo(room), role, list, known(), state.issue);
      if (!found.length) throw new Stop(problemOf(state.issue), state.issue.ai);
      const answer = await question(room, role, live, { kind: "model", role, issue: state.issue, options: found });
      if (typeof answer === "boolean") throw new Stop("held");
      use(room, role, live, answer);
    }
  }

  /** 띄웠다가 모델이 거절되거나 한도에 걸렸다. 대안을 골랐으면 true, 대안이 없거나 고르지 않았으면 false. tried는 이번에 거절된 모델이다. */
  async function swap(room: Room, role: Role, live: Live, model: string, reason: "model" | "limit", tried: string[]): Promise<boolean> {
    const { ai } = live;
    const before = await catalog();
    const label = before[ai].find((m) => m.id === model)?.name.replace(/\s*\([^)]*\)$/, "") ?? model;
    if (reason === "model") {
      refuseModel(ai, model);
      onChange(room.id, "models");
    }
    tried.push(model);
    // 한도는 보통 그 AI 전체에 걸린다. 일부 모델에만 걸리는 한도가 있는 줄 알 때만 같은 회사의 다른 모델을 권한다.
    const partial = known().usage?.[ai]?.windows.some((w) => w.scope && model.includes(w.scope.toLowerCase()));
    const issue: Issue = { reason, ai, label, level: room.levels[role] };
    const found = options(room, isSolo(room), role, await catalog(), known(), issue, (a, m) => tried.includes(m) || (reason === "limit" && a === ai && !partial));
    if (!found.length) return false;
    const answer = await question(room, role, live, { kind: "model", role, issue, options: found });
    if (typeof answer === "boolean") return false;
    use(room, role, live, answer);
    return true;
  }

  /**
   * 다른 회사가 만든 글을 이 역할에 건네기 전에 승인을 받는다. from은 지금 건넬 글을 만든 AI다.
   * steps는 이 작업에서 이어질 단계다. 받는 쪽을 미리 알 수 있는 것을 함께 보여 단계마다 다시 묻지 않는다.
   */
  async function send(room: Room, role: Role, live: Live, model: string, from: Ai[], scope: Scope, steps: Step[]): Promise<void> {
    const left = (to: Omit<Route, "from">, ais: Ai[]): Route => ({ ...to, from: AIS.filter((a) => a !== to.ai && ais.includes(a) && !scope.granted.has(keyOf(a, to))) });
    const now = left({ ai: live.ai, role, model }, from);
    if (!now.from.length) return;
    const list = await catalog();
    const routes = [now];
    for (const step of steps) {
      const state = check(room, isSolo(room), step.role, list, known());
      if (!("model" in state)) continue;
      const same = step.role === role;
      const route = left({ ai: room.roles[step.role], role: step.role, model: state.model }, [...step.from, ...(same ? from : [])]);
      if (same) routes[0] = route;
      else if (route.from.length) routes.push(route);
    }
    if ((await question(room, role, live, { kind: "send", routes })) !== true) throw new Stop("held");
    for (const route of routes) for (const a of route.from) scope.granted.add(keyOf(a, route));
  }

  return {
    ready, swap, send, commit, touch,
    /** 그 방에서 사용자의 답을 기다리는 확인. */
    list: (roomId: string): Approval[] => [...waiting.values()].map((w) => w.ask).filter((a) => a.roomId === roomId),
    /** 확인에 답한다. 대안의 자리(번호), 자료를 보내기(true), 취소(false). 이미 끝났거나 다른 방의 것이면 아무 일도 하지 않는다. */
    answer(roomId: string, id: string, value: number | boolean): void {
      const w = waiting.get(id);
      if (!w || w.ask.roomId !== roomId) return;
      if (value === false) w.done(false);
      else if (w.ask.kind === "send" && value === true) w.done(true);
      else if (w.ask.kind === "model" && typeof value === "number" && w.ask.options[value]) w.done(w.ask.options[value]);
    },
    /** 멈추기. 기다리던 확인을 거절로 끝낸다. */
    cancel(roomId: string, lane?: Lane): void {
      for (const w of waiting.values()) if (w.ask.roomId === roomId && (!lane || w.ask.lane === lane)) w.done(false);
    },
  };
}
