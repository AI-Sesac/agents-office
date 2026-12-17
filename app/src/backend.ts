import type { Action as AppAction, Offer } from "./talk/ocu";
import type { Lang } from "./i18n/lang";
import { tr } from "./i18n/lang";
import type { HookAi, HooksPending } from "./settings";
import { browserOpenAddress, classifyBrowserAddress, type BrowserLook, type BrowserStatus, type BrowserStepResult } from "./browser";
import type { Confirm, DeletePreview } from "./confirm";
import { LEVELS, ROLES, type Ai, type Level, type Role, type Team } from "./roles";
import type { Message, Room } from "./rooms";
import type { SampleSeed } from "./sample";
import type { Skill } from "./skills";
import type { FileStamp } from "./team";
import type { FetchedPage } from "./web";

/** keepStdin이면 입력을 닫지 않고 두었다가 cliInput으로 한 줄을 넣는다(로그인 명령에 인증 코드를 넘길 때). */
/** 이어가는 대화 하나의 크기. used와 window는 토큰 수이고, 모르면 null이다. */
export type SessionUsage = { ai: Ai; role: Role; used: number | null; window: number | null };
export type Handover = { note: string; createdAt: string };
/** 방의 터미널. command가 없으면 사용자가 연 셸이다. n은 방 안의 번호(1부터)로, 팀장이 키를 보낼 곳을 이것으로 가리킨다. */
export type TermInfo = { id: string; roomId: string; n: number; command: string | null; running: boolean; code: number | null };
/** 터미널의 출력 한 조각(end는 지금까지 흘린 글자 수), 또는 끝남. */
export type TermEvent = { id: string; data: string; end: number } | { id: string; exit: true };
export type Run = { runId: string; cmd: string; args: string[]; prompt: string; cwd?: string; keepStdin?: boolean; streamStderr?: boolean };
export type UpdateOffer = { version: string; manualOnly: boolean };
export type UpdateBlockers = { working: boolean; terms: number };
export type UpdateProgress = { got: number; total: number | null } | { installing: true };

export type AllowedProgram = { roomId: string; topic: string; program: string };

/** 뒤쪽 창구. 화면과 로직은 이것만 쓴다. 시험과 브라우저에서는 가짜로 바꿔 끼운다. */
export type McpAi = "claude" | "codex";
export type McpServer = {
  name: string;
  source: "user" | "plugin" | "connector";
  plugin: string | null;
  pluginId: string | null;
  transport: "stdio" | "http" | null;
  state: "unknown" | "connected" | "needs_auth" | "failed";
  on: boolean;
};

export type OcuPermissions = { accessibilityTrusted: boolean; screenCaptureGranted: boolean };
export type OcuPane = "accessibility" | "screenRecording";

export type Backend = {
  fetchPage(url: string): Promise<FetchedPage | null>;
  listRooms(): Promise<Room[]>;
  seedSample(seed: SampleSeed): Promise<string>;
  tourAuto(): Promise<boolean>;
  createRoom(room: Room): Promise<void>;
  setTopic(id: string, topic: string): Promise<void>;
  /** 방을 지운다. 대화와 팀 구성이 지워지고, 방의 폴더와 파일은 남는다. */
  deleteRoom(id: string): Promise<void>;
  /** 1:1 방을 팀으로 키운다. 1:1로 이어가던 대화는 버린다. 되돌리는 길은 없다. */
  toTeam(id: string, team: Team): Promise<void>;
  /** 방의 폴더를 연다. */
  openFolder(id: string): Promise<string>;
  /** 글을 클립보드에 넣는다. */
  copyText(text: string): Promise<void>;
  /** 작업 표시줄(맥은 Dock)의 아이콘으로 돌아올 곳을 알린다. */
  requestAttention(): Promise<void>;
  notify(title: string, body: string, roomId?: string): Promise<void>;
  ocuSetting(on?: boolean): Promise<boolean>;
  ocuPending(id: number): Promise<boolean>;
  ocuRequest(owner: { room: string; role: Role; ai: Ai; run: string }, scope: "view" | "control"): Promise<Offer>;
  ocuAnswer(id: number, choice: number, visual?: boolean): Promise<void>;
  ocuStep(id: number, number: number, action: AppAction, find: string[]): Promise<string | null>;
  ocuEnd(id: number): Promise<void>;
  ocuPermissions(): Promise<OcuPermissions | null>;
  openOcuSettings(pane: OcuPane): Promise<void>;
  openNotifySettings(): Promise<void>;
  onNoticeOpen(cb: (roomId: string | null) => void): () => void;
  /** 창의 제목줄을 테마에 맞춘다. null이면 시스템을 따른다. */
  setWindowTheme(theme: "light" | "dark" | null): Promise<void>;
  /** 화면 전체의 배율을 바꾼다(글자 크기). 1이 원래 크기다. */
  setLang(lang: Lang): Promise<void>;
  setWindowZoom(scale: number): Promise<void>;
  setRole(roomId: string, role: Role, ai: Ai, level: Level): Promise<void>;
  /** 방의 켠 AI, 역할, 추론 수준를 한꺼번에 바꾼다. AI가 바뀐 역할은 새 대화로 시작한다. */
  setTeam(roomId: string, team: Team): Promise<void>;
  listMessages(roomId: string): Promise<Message[]>;
  /** 방의 끝에 붙이고 순번을 돌려준다. */
  addMessage(message: Omit<Message, "seq">): Promise<number>;
  /** id가 이 글자로 시작하는 말. 어느 방의 것이든 찾는다. 없으면 null. */
  findMessage(prefix: string): Promise<Message | null>;
  /** 이어서 대화하기 위한 대화 id. */
  getSession(roomId: string, ai: Ai, role: Role): Promise<string | null>;
  /** rules: 그 대화가 받은 역할 지시문의 판. */
  setSession(roomId: string, ai: Ai, role: Role, sessionId: string | null, rules?: string): Promise<void>;
  getRules(roomId: string, ai: Ai, role: Role): Promise<string | null>;
  /** 이어가는 대화의 크기(토큰)와 대화창 크기를 적는다. 대화 id가 바뀌면 뒤쪽이 비운다. */
  setUsage(roomId: string, ai: Ai, role: Role, used: number, window: number | null): Promise<void>;
  listUsage(roomId: string): Promise<SessionUsage[]>;
  /** 팀장의 대화를 새로 열 때 앞의 대화가 쓴 인계 노트. 역할마다 마지막 것 하나. */
  getHandover(roomId: string, role: Role): Promise<Handover | null>;
  setHandover(roomId: string, role: Role, note: string, createdAt: string): Promise<void>;
  /** 코덱스 대화의 크기. 코덱스가 남기는 기록 파일에서 읽는다. 못 찾으면 null. */
  codexContext(threadId: string): Promise<{ used: number; window: number | null } | null>;
  /** 코덱스가 since(ISO 시각) 뒤에 돌린 명령과 결과. 기록 파일에서 읽는다. */
  codexCalls(threadId: string, since: string): Promise<{ command: string; output: string }[]>;
  /** 확인 카드를 만든다. 항상 대기로 시작한다. */
  addConfirm(card: Pick<Confirm, "id" | "roomId" | "kind" | "summary" | "detail" | "createdAt">): Promise<void>;
  /** 방의 끝나지 않은 카드. */
  listConfirms(roomId: string): Promise<Confirm[]>;
  /** 그 방에서 실행 카드를 "계속 허용"한 프로그램. */
  listAllows(roomId: string): Promise<string[]>;
  addAllow(roomId: string, program: string): Promise<void>;
  listAllAllows(): Promise<AllowedProgram[]>;
  removeAllow(roomId: string, program: string): Promise<void>;
  clearAllows(): Promise<void>;
  /** 사용자의 결정. approve가 아니면 나중에로 둔다. */
  decideConfirm(id: string, approve: boolean): Promise<void>;
  /** 나중에로 둔 카드를 삭제한다(실행하지 않고 목록에서 뺀다). 나중에가 아니면 `not_later`를 던진다. */
  dismissConfirm(id: string): Promise<void>;
  /**
   * 승인된 카드를 실행한다. 승인되지 않았으면 `not_approved`를 던진다.
   * 지우기와 내보내기는 여기서 끝나고 한 일의 요약을 돌려준다. 나머지는 실행할 명령을 돌려주며, 돌린 뒤 finishConfirm을 부른다.
   */
  runConfirm(id: string, dest?: string, deleteStamp?: string): Promise<string>;
  previewDelete(id: string): Promise<DeletePreview>;
  finishConfirm(id: string, ok: boolean, result: string): Promise<void>;
  /** 방의 폴더를 만드는 자리. */
  baseFolder(): Promise<string>;
  baseFolderDefault(): Promise<string>;
  setBaseFolder(path: string | null): Promise<string>;
  which(cmd: string, resolve?: boolean): Promise<string | null>;
  latestCliVersion(ai: Ai): Promise<string | null>;
  /** AI가 셸로 닿는 범위를 정하는 데 쓰는 경로. 홈 폴더와 맥의 사용자 캐시 폴더. */
  reachPaths(): Promise<{ home: string | null; userCache: string | null }>;
  /** AI별 사용자 훅 설정. 저장된 값이 없으면 켬. */
  mcpList(ai: McpAi, opts?: { folder?: string; probe?: boolean; fresh?: boolean; watch?: boolean }): Promise<McpServer[]>;
  mcpDisabled(ai: McpAi): Promise<string[]>;
  mcpSet(ai: McpAi, name: string, on: boolean): Promise<string[]>;
  hooksGet(ai: HookAi): Promise<boolean>;
  hooksSet(ai: HookAi, on: boolean): Promise<void>;
  codexHooksPending(): Promise<HooksPending>;
  /** 방의 폴더에 지침 파일이 있으면, 켜진 AI가 읽는 이름으로 없는 것을 채운다. 만든 것과 만든 방식(link: 바로가기, same: 하드 링크, copy: 사본)을 돌려준다. */
  syncRules(folder: string, ais: Ai[]): Promise<{ made: string; from: string; how: "link" | "same" | "copy" }[]>;
  /** 폴더 고르는 창. 취소하면 null. */
  pickFolder(): Promise<string | null>;
  /** 파일 고르는 창. 취소하면 빈 목록. */
  pickFiles(): Promise<string[]>;
  /** 폴더 바로 아래의 파일 이름(정렬됨). 폴더가 없으면 빈 목록. */
  listFiles(dir: string): Promise<string[]>;
  /** 파일을 방에 붙인다. 폴더 밖의 파일은 폴더 안 `첨부`로 복사한다. 방의 폴더에서 본 경로를 돌려준다. */
  attachFile(folder: string, source: string): Promise<string>;
  /** 붙여넣은 내용을 폴더 안 `첨부`에 파일로 만든다. */
  attachBytes(folder: string, name: string, bytes: Uint8Array): Promise<string>;
  /** sinceMs 뒤에 바뀐 방 폴더의 글 파일을 BOM 없는 UTF-8로 맞춘다(윈도우만. 다른 곳에서는 아무것도 하지 않는다). 바꾼 파일을 돌려준다. */
  fixText(folder: string, sinceMs: number): Promise<string[]>;
  /** 방 폴더의 파일 목록(경로, 크기, 고친 시각). 만들기 전후를 비교해 검토에게 알린다. 읽지 못하면 null. */
  folderState(folder: string): Promise<FileStamp[] | null>;
  /** 창 위로 파일을 끌고 들어오고, 나가고, 놓는 것을 알린다. 돌려주는 함수를 부르면 그만 듣는다. */
  onDrag(cb: (e: { type: "enter" | "leave" } | { type: "drop"; paths: string[] }) => void): () => void;
  /**
   * 명령을 띄운다. stdout은 줄마다 onLine으로 온다. 종료 코드 0이면 끝나고, 아니면 오류 문자열을 던진다:
   * `spawn_failed:…`, `exit:<코드>:<stderr 끝>`, `cancelled`, `killed`.
   */
  runCli(run: Run, onLine: (line: string) => void): Promise<void>;
  /** keepStdin으로 띄운 실행에 한 줄을 넣고 입력을 닫는다. */
  cliInput(runId: string, text: string): Promise<void>;
  /** 로그인 주소를 브라우저로 연다. Google 로그인 주소만 연다. */
  openLoginUrl(url: string): Promise<void>;
  /** 답에 적힌 웹 링크(http, https)를 기본 브라우저로 연다. */
  openWebUrl(url: string): Promise<void>;
  browserStatus(): Promise<BrowserStatus>;
  browserSet(on?: boolean, app?: string): Promise<BrowserStatus>;
  browserOpen(): Promise<void>;
  browserDo(roomId: string, step: string, allowed?: string): Promise<BrowserStepResult>;
  browserLook(roomId: string, shot: boolean): Promise<BrowserLook>;
  browserCloseRoom(roomId: string): Promise<void>;
  browserClear(): Promise<void>;
  browserDownloadOpen(): Promise<void>;
  checkUpdate(): Promise<UpdateOffer | null>;
  updateBlockers(): Promise<UpdateBlockers>;
  installUpdate(onProgress: (p: UpdateProgress) => void): Promise<void>;
  /** AI 하나가 이 방(폴더)에서 읽는 사용자 스킬. 입력창의 `/` 목록에 쓴다. */
  listSkills(ai: Ai, folder: string): Promise<Skill[]>;
  cancel(runId: string): Promise<boolean>;
  /** 방의 폴더에서 터미널을 연다. command가 없으면 셸, 있으면 그 명령이 돈다(끝나지 않아도 된다). */
  openTerm(roomId: string, cwd: string, command: string | null, cols?: number, rows?: number): Promise<TermInfo>;
  listTerms(roomId: string): Promise<TermInfo[]>;
  /** 들고 있는 뒤쪽 출력과 그 끝. 화면이 다시 붙을 때 쓴다. */
  termBuffer(id: string): Promise<{ data: string; end: number }>;
  /** 터미널에 키를 넣는다. 화면에서 친 것과 팀장이 보낸 것이 모두 이리로 온다. */
  writeTerm(id: string, data: string): Promise<void>;
  resizeTerm(id: string, cols: number, rows: number): Promise<void>;
  /** 터미널을 끝내고 지운다. */
  closeTerm(id: string): Promise<void>;
  /** 터미널의 출력과 끝남을 받는다. 그만 받으려면 돌려준 함수를 부른다. */
  onTerm(fn: (e: TermEvent) => void): () => void;
};

export async function tauriBackend(): Promise<Backend> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const taps = new Map<string, (line: string) => void>();
  await listen<{ runId: string; line: string }>("cli-line", (e) => taps.get(e.payload.runId)?.(e.payload.line));
  const termTaps = new Set<(e: TermEvent) => void>();
  await listen<{ id: string; data: string; end: number }>("term", (e) => termTaps.forEach((f) => f(e.payload)));
  await listen<string>("term-exit", (e) => termTaps.forEach((f) => f({ id: e.payload, exit: true })));
  const noticeTaps = new Set<(roomId: string | null) => void>();
  await listen<string | null>("notice-open", ({ payload }) => noticeTaps.forEach((cb) => cb(payload)));
  const browserCloseRoom = (roomId: string) => invoke<void>("browser_close_room", { roomId });
  return {
    fetchPage: (url) => invoke<FetchedPage | null>("fetch_page", { url }).catch(() => null),
    listRooms: () => invoke("room_list"),
    seedSample: (seed) => invoke("sample_room_seed", { seed }),
    tourAuto: () => invoke("tour_auto"),
    createRoom: (room) => invoke("room_create", { room: { ...room, mode: room.mode ?? "team" } }),
    setTopic: (id, topic) => invoke("room_set_topic", { id, topic }),
    // 방을 지우면 그 방의 터미널도 끝낸다.
    deleteRoom: async (id) => {
      await invoke("room_delete", { id });
      await Promise.all([invoke("term_close_room", { roomId: id }), browserCloseRoom(id).catch(() => {})]);
    },
    toTeam: (id, team) => invoke("room_to_team", { id, ...team }),
    openFolder: (id) => invoke("room_open_folder", { id }),
    copyText: (text) => invoke("copy_text", { text }),
    requestAttention: () => invoke("request_attention"),
    notify: (title, body, roomId) => invoke("notify_send", { title, body, roomId }),
    ocuSetting: (on) => invoke("ocu_setting", { on }),
    ocuPending: (id) => invoke("ocu_pending", { id }),
    ocuRequest: (owner, scope) => invoke("ocu_request", { owner, scope }),
    ocuAnswer: (id, choice, visual) => invoke("ocu_answer", { id, choice, visual }),
    ocuStep: (id, number, action, find) => invoke("ocu_step", { id, number, action, find }),
    ocuEnd: (id) => invoke("ocu_end", { id }),
    ocuPermissions: () => invoke("ocu_permissions"),
    openOcuSettings: (pane) => invoke("ocu_settings_open", { pane }),
    openNotifySettings: () => invoke("notify_settings_open"),
    onNoticeOpen: (cb) => {
      noticeTaps.add(cb);
      return () => noticeTaps.delete(cb);
    },
    setWindowTheme: (theme) => invoke("window_theme", { theme }),
    setLang: (lang) => invoke("set_lang", { lang }),
    setWindowZoom: (scale) => invoke("window_zoom", { scale }),
    setRole: (roomId, role, ai, level) => invoke("room_role_set", { roomId, role, ai, level }),
    setTeam: (roomId, team) => invoke("room_team_set", { roomId, ...team }),
    listMessages: (roomId) => invoke("message_list", { roomId }),
    addMessage: (message) => invoke("message_add", { message }),
    findMessage: (prefix) => invoke("message_find", { prefix }),
    getSession: (roomId, ai, role) => invoke("session_get", { roomId, ai, role }),
    setSession: (roomId, ai, role, sessionId, rules) => invoke("session_set", { roomId, ai, role, sessionId, rules: rules ?? null }),
    getRules: (roomId, ai, role) => invoke("session_rules", { roomId, ai, role }),
    setUsage: (roomId, ai, role, used, window) => invoke("session_usage_set", { roomId, ai, role, used, window }),
    listUsage: (roomId) => invoke("session_usage_list", { roomId }),
    getHandover: (roomId, role) => invoke("handover_get", { roomId, role }),
    setHandover: (roomId, role, note, createdAt) => invoke("handover_set", { roomId, role, note, createdAt }),
    codexContext: (threadId) => invoke("codex_context", { threadId }),
    codexCalls: (threadId, since) => invoke("codex_calls", { threadId, since }),
    addConfirm: (confirm) => invoke("confirm_add", { confirm }),
    listConfirms: (roomId) => invoke("confirm_list", { roomId }),
    listAllows: (roomId) => invoke("allow_list", { roomId }),
    addAllow: (roomId, program) => invoke("allow_add", { roomId, program }),
    decideConfirm: (id, approve) => invoke("confirm_decide", { id, approve, at: new Date().toISOString() }),
    dismissConfirm: (id) => invoke("confirm_dismiss", { id, at: new Date().toISOString() }),
    runConfirm: (id, dest, deleteStamp) => invoke("confirm_run", { id, dest, deleteStamp }),
    previewDelete: (id) => invoke("delete_preview", { id }),
    finishConfirm: (id, ok, result) => invoke("confirm_finish", { id, ok, result }),
    baseFolder: () => invoke("base_folder"),
    baseFolderDefault: () => invoke("base_folder_default"),
    setBaseFolder: (path) => invoke("base_folder_set", { path }),
    listAllAllows: () => invoke("allow_list_all"),
    removeAllow: (roomId, program) => invoke("allow_remove", { roomId, program }),
    clearAllows: () => invoke("allow_clear"),
    which: (cmd, resolve) => invoke("which", { cmd, resolve }),
    latestCliVersion: (ai) => invoke("latest_cli_version", { ai }),
    reachPaths: () => invoke("reach_paths"),
    mcpList: (ai, opts) => invoke("mcp_list", { ai, ...opts }),
    mcpDisabled: (ai) => invoke("mcp_disabled_get", { ai }),
    mcpSet: (ai, name, on) => invoke("mcp_set", { ai, name, on }),
    hooksGet: (ai) => invoke("hooks_get", { ai }),
    hooksSet: (ai, on) => invoke("hooks_set", { ai, on }),
    codexHooksPending: () => invoke("codex_hooks_pending"),
    syncRules: (folder, ais) => invoke("rules_sync", { folder, ais }),
    pickFolder: async () => {
      const p = await open({ directory: true, canCreateDirectories: true });
      return typeof p === "string" ? p : null;
    },
    pickFiles: async () => {
      const p = await open({ multiple: true });
      return Array.isArray(p) ? p : p ? [p] : [];
    },
    listFiles: (dir) => invoke<string[]>("list_files", { dir }).catch(() => []),
    attachFile: (folder, source) => invoke("attach_copy", { folder, source }),
    attachBytes: (folder, name, bytes) => invoke("attach_save", { folder, name, bytes: Array.from(bytes) }),
    fixText: (folder, sinceMs) => invoke<string[]>("utf8_fix", { folder, sinceMs }).catch(() => []),
    folderState: (folder) => invoke<FileStamp[]>("folder_state", { folder }).catch(() => null),
    onDrag: (cb) => {
      const offs = [
        listen("tauri://drag-enter", () => cb({ type: "enter" })),
        listen("tauri://drag-leave", () => cb({ type: "leave" })),
        listen<{ paths: string[] }>("tauri://drag-drop", (e) => cb({ type: "drop", paths: e.payload.paths ?? [] })),
      ];
      return () => offs.forEach((p) => p.then((off) => off()));
    },
    runCli: async (run, onLine) => {
      taps.set(run.runId, onLine);
      try {
        await invoke("run_cli", run);
      } finally {
        taps.delete(run.runId);
      }
    },
    cliInput: (runId, text) => invoke("cli_input", { runId, text }),
    openLoginUrl: (url) => invoke("open_login_url", { url }),
    openWebUrl: (url) => invoke("open_web_url", { url }),
    browserStatus: () => invoke("browser_status"),
    browserSet: (on, app) => invoke("browser_set", { on, app }),
    browserOpen: () => invoke("browser_open"),
    browserDo: (roomId, step, allowed) => invoke("browser_do", { roomId, step, allowed }),
    browserLook: (roomId, shot) => invoke("browser_look", { roomId, shot }),
    browserCloseRoom,
    browserClear: () => invoke("browser_clear"),
    browserDownloadOpen: () => invoke("browser_download_open"),
    checkUpdate: () => invoke("update_check"),
    updateBlockers: () => invoke("update_blockers"),
    installUpdate: async (onProgress) => {
      const unlisten = await listen<UpdateProgress>("update-progress", ({ payload }) => onProgress(payload));
      try {
        await invoke("update_install");
      } finally {
        unlisten();
      }
    },
    listSkills: (ai, folder) => invoke("list_skills", { ai, folder }),
    cancel: (runId) => invoke("cancel", { runId }),
    openTerm: (roomId, cwd, command, cols = 100, rows = 30) => invoke("term_open", { roomId, cwd, command, cols, rows }),
    listTerms: (roomId) => invoke("term_list", { roomId }),
    termBuffer: (id) => invoke("term_buffer", { id }),
    writeTerm: (id, data) => invoke("term_write", { id, data }),
    resizeTerm: (id, cols, rows) => invoke("term_resize", { id, cols, rows }),
    closeTerm: (id) => invoke("term_close", { id }),
    onTerm: (fn) => {
      termTaps.add(fn);
      return () => termTaps.delete(fn);
    },
  };
}

/** 가짜 명령. 줄을 내보내고, 오류 문자열을 던지면 실패다. cancelled는 취소될 때까지 기다리는 약속이다. */
/** input은 keepStdin으로 띄운 실행에 cliInput으로 넣은 글이다. */
export type FakeCli = (run: Run, onLine: (line: string) => void, cancelled: Promise<void>, input?: Promise<string>) => Promise<void>;

type MemoryBackend = Backend & {
  runs: Run[];
  opened: string[];
  fixed: { folder: string; sinceMs: number }[];
  codexContexts: Map<string, { used: number; window: number | null }>;
  codexCallLog: Map<string, { command: string; output: string }[]>;
  terms: (TermInfo & { out: string; written: string[] })[];
  update: UpdateOffer | null;
  blockers: UpdateBlockers | null;
  installResult: Backend["installUpdate"];
};

export function memoryBackend(cli: FakeCli = async () => {}): MemoryBackend {
  const inputs = new Map<string, (text: string) => void>();
  const opened: string[] = [];
  const rooms: Room[] = [];
  const messages: Message[] = [];
  const sessions = new Map<string, string>();
  const rules = new Map<string, string>();
  const usage = new Map<string, SessionUsage>();
  const handovers = new Map<string, Handover>();
  const codexContexts = new Map<string, { used: number; window: number | null }>();
  const codexCallLog = new Map<string, { command: string; output: string }[]>();
  const stops = new Map<string, () => void>();
  const runs: Run[] = [];
  // fixText를 부른 기록.
  const fixed: { folder: string; sinceMs: number }[] = [];
  const confirms: Confirm[] = [];
  const allows = new Map<string, Set<string>>();
  let browser: BrowserStatus = { on: true, apps: [{ id: "chrome", name: "Chrome" }], app: "chrome", running: false };
  const disabled = new Map<McpAi, Set<string>>();
  const fakeServers: Omit<McpServer, "on">[] = [
    { name: "pencil", source: "user", plugin: null, pluginId: null, transport: "stdio", state: "unknown" },
    { name: "postman-mcp", source: "plugin", plugin: "postman", pluginId: "postman@postman", transport: "http", state: "needs_auth" },
    { name: "claude.ai Supabase", source: "connector", plugin: null, pluginId: null, transport: "http", state: "unknown" },
  ];
  const hooks = new Map<HookAi, boolean>();
  const tabs = new Map<string, string>();
  const defaultBase = "/Documents/agent_office";
  let baseFolder = defaultBase;
  // 가짜 터미널. out은 시험이 채우는 출력, written은 들어온 키.
  const terms: (TermInfo & { out: string; written: string[] })[] = [];
  const termTaps = new Set<(e: TermEvent) => void>();
  const term = (id: string) => {
    const t = terms.find((x) => x.id === id);
    if (!t) throw "no_term";
    return t;
  };
  const card = (id: string) => {
    const c = confirms.find((x) => x.id === id);
    if (!c) throw "no_confirm";
    return c;
  };
  const room = (id: string) => {
    const r = rooms.find((x) => x.id === id);
    if (!r) throw new Error("no_room");
    return r;
  };
  const backend: MemoryBackend = {
    runs,
    terms,
    codexContexts,
    codexCallLog,
    opened,
    fixed,
    // 최근에 말한 방이 위. 말이 없는 방은 만든 때로 친다.
    listRooms: async () => {
      const at = (r: Room) => messages.filter((m) => m.roomId === r.id).at(-1)?.createdAt ?? r.createdAt;
      return rooms
        .map((r, i) => ({ r, i }))
        .sort((a, b) => (at(a.r) < at(b.r) ? 1 : at(a.r) > at(b.r) ? -1 : a.i - b.i))
        .map(({ r }) => ({ ...r, last: messages.filter((m) => m.roomId === r.id).at(-1)?.body ?? null }));
    },
    deleteRoom: async (id) => {
      room(id);
      rooms.splice(rooms.findIndex((r) => r.id === id), 1);
      allows.delete(id);
      await backend.browserCloseRoom(id).catch(() => {});
      for (let i = messages.length - 1; i >= 0; i--) if (messages[i].roomId === id) messages.splice(i, 1);
      for (const k of [...sessions.keys()]) if (k.startsWith(`${id}|`)) sessions.delete(k);
      for (let i = confirms.length - 1; i >= 0; i--) if (confirms[i].roomId === id) confirms.splice(i, 1);
    },
    toTeam: async (id, team) => {
      const r = rooms.find((r) => r.id === id);
      if (r?.kind === "sample") throw new Error("sample_room");
      if (r?.mode !== "solo") throw new Error("not_solo");
      if (!team.ais.length) throw new Error("no_ai");
      if (Object.keys(team.roles).length !== ROLES.length || !ROLES.every((role) => team.ais.includes(team.roles[role]))) throw new Error("bad_roles");
      if (Object.keys(team.levels).length !== ROLES.length || !ROLES.every((role) => LEVELS.includes(team.levels[role]))) throw new Error("bad_levels");
      if (new Set(team.ais).size !== team.ais.length) throw new Error("UNIQUE constraint failed: room_ais.room_id, room_ais.ai");
      Object.assign(r, { mode: "team", ais: [...team.ais], roles: { ...team.roles }, levels: { ...team.levels }, models: { ...team.models } });
      for (const k of sessions.keys()) {
        if (!k.startsWith(`${id}|`)) continue;
        sessions.delete(k);
        usage.delete(k);
        rules.delete(k);
      }
    },
    openFolder: async (id) => room(id).folder,
    copyText: async () => {},
    requestAttention: async () => {},
    notify: async () => {},
    ocuSetting: async () => false,
    ocuPending: async () => false,
    ocuRequest: async () => { throw "ocu_off"; },
    ocuAnswer: async () => { throw "ocu_off"; },
    ocuStep: async () => { throw "ocu_off"; },
    ocuEnd: async () => {},
    ocuPermissions: async () => null,
    openOcuSettings: async () => {},
    openNotifySettings: async () => {},
    onNoticeOpen: () => () => {},
    setWindowTheme: async () => {},
    setLang: async () => {},
    setWindowZoom: async () => {},
    seedSample: async ({ lines, ...seed }) => {
      const existing = rooms.find((r) => r.kind === "sample");
      if (existing) return existing.id;
      const start = Date.parse(seed.createdAt);
      const seeded = lines.map((line, i) => ({
        ...line,
        id: crypto.randomUUID(),
        roomId: seed.id,
        seq: i + 1,
        createdAt: new Date(start + i * 1000).toISOString(),
        attachments: [],
      }));
      rooms.unshift({ ...seed, kind: "sample", mode: "team", folder: "" });
      messages.push(...seeded);
      return seed.id;
    },
    tourAuto: async () => true,
    createRoom: async (r) => {
      if (!r.topic.trim()) throw new Error("empty_topic");
      if (r.mode === "solo" && r.ais.length !== 1) throw new Error("bad_mode");
      rooms.unshift({ ...r, topic: r.topic.trim(), mode: r.mode ?? "team" });
    },
    setTopic: async (id, topic) => {
      if (!topic.trim()) throw new Error("empty_topic");
      room(id).topic = topic.trim();
    },
    setRole: async (roomId, role, ai, level) => {
      const r = room(roomId);
      if (!r.ais.includes(ai)) throw new Error("bad_roles");
      if (r.roles[role] !== ai) for (const k of [...sessions.keys()]) if (k.startsWith(`${roomId}|`) && k.endsWith(`|${role}`)) sessions.delete(k);
      r.roles = { ...r.roles, [role]: ai };
      r.levels = { ...r.levels, [role]: level };
    },
    setTeam: async (roomId, team) => {
      const r = room(roomId);
      for (const k of [...sessions.keys()]) {
        const [id, ai, role] = k.split("|");
        if (id === roomId && team.roles[role as Role] !== ai) sessions.delete(k);
      }
      Object.assign(r, { ais: [...team.ais], roles: { ...team.roles }, levels: { ...team.levels }, models: { ...team.models } });
    },
    listMessages: async (roomId) => messages.filter((m) => m.roomId === roomId),
    fetchPage: async () => null,
    addMessage: async (message) => {
      const seq = messages.filter((m) => m.roomId === message.roomId).length + 1;
      messages.push({ ...message, seq });
      return seq;
    },
    findMessage: async (prefix) => messages.find((m) => m.id.startsWith(prefix)) ?? null,
    getSession: async (roomId, ai, role) => sessions.get(`${roomId}|${ai}|${role}`) ?? null,
    setSession: async (roomId, ai, role, id, stamp) => {
      const key = `${roomId}|${ai}|${role}`;
      // 대화가 바뀌면 잰 크기와 지시문의 판은 버린다(뒤쪽과 같다).
      if (sessions.get(key) !== id) {
        usage.delete(key);
        rules.delete(key);
      }
      if (stamp) rules.set(key, stamp);
      if (id) sessions.set(key, id);
      else sessions.delete(key);
    },
    getRules: async (roomId, ai, role) => (sessions.has(`${roomId}|${ai}|${role}`) ? rules.get(`${roomId}|${ai}|${role}`) ?? null : null),
    setUsage: async (roomId, ai, role, used, window) => {
      if (sessions.has(`${roomId}|${ai}|${role}`)) usage.set(`${roomId}|${ai}|${role}`, { ai, role, used, window });
    },
    listUsage: async (roomId) => [...usage.entries()].filter(([k]) => k.startsWith(`${roomId}|`) && sessions.has(k)).map(([, u]) => ({ ...u })),
    getHandover: async (roomId, role) => handovers.get(`${roomId}|${role}`) ?? null,
    setHandover: async (roomId, role, note, createdAt) => { handovers.set(`${roomId}|${role}`, { note, createdAt }); },
    codexContext: async (threadId) => codexContexts.get(threadId) ?? null,
    codexCalls: async (threadId) => codexCallLog.get(threadId) ?? [],
    addConfirm: async (c) => {
      // 같은 일을 묻는 카드가 아직 열려 있으면 또 만들지 않는다.
      const same = (x: Confirm) => x.roomId === c.roomId && x.kind === c.kind && x.detail === c.detail.trim();
      if (confirms.some((x) => same(x) && !["done", "failed", "dismissed"].includes(x.status))) return;
      confirms.push({ ...c, detail: c.detail.trim(), status: "pending", result: null, decidedAt: null });
    },
    listAllows: async (roomId) => [...(allows.get(roomId) ?? [])].sort(),
    addAllow: async (roomId, program) => { allows.set(roomId, new Set([...(allows.get(roomId) ?? []), program])); },
    listConfirms: async (roomId) => confirms.filter((c) => c.roomId === roomId && !["done", "failed", "dismissed"].includes(c.status)).map((c) => ({ ...c })),
    decideConfirm: async (id, approve) => {
      const c = card(id);
      if (c.status !== "pending" && c.status !== "later" && !(c.status === "approved" && !approve)) throw "not_pending";
      c.status = approve ? "approved" : "later";
      c.decidedAt = new Date().toISOString();
    },
    dismissConfirm: async (id) => {
      const c = card(id);
      if (c.status !== "later") throw "not_later";
      c.status = "dismissed";
      c.decidedAt = new Date().toISOString();
    },
    previewDelete: async (id) => {
      const c = card(id);
      return { links: [], affected: [], stamp: c.detail };
    },
    runConfirm: async (id, _dest, deleteStamp) => {
      const c = card(id);
      if (c.status !== "approved") throw "not_approved";
      if (c.kind === "delete" && deleteStamp !== c.detail) {
        Object.assign(c, { status: "pending", result: "delete_changed" });
        throw "delete_changed";
      }
      c.status = c.kind === "delete" || c.kind === "export" ? "done" : "running";
      return c.kind === "delete" || c.kind === "export" ? String(c.detail.split("\n").length) : c.detail;
    },
    finishConfirm: async (id, ok, result) => {
      const c = card(id);
      if (c.status !== "running") throw "not_running";
      Object.assign(c, { status: ok ? "done" : "failed", result });
    },
    baseFolder: async () => baseFolder,
    baseFolderDefault: async () => defaultBase,
    setBaseFolder: async (path) => {
      if (path !== null && !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path)) throw "not_absolute";
      baseFolder = path ?? defaultBase;
      return baseFolder;
    },
    listAllAllows: async () => [...rooms]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap(({ id: roomId, topic }) => [...(allows.get(roomId) ?? [])].sort().map((program) => ({ roomId, topic, program }))),
    removeAllow: async (roomId, program) => { allows.get(roomId)?.delete(program); },
    clearAllows: async () => { allows.clear(); },
    which: async (cmd) => `/usr/local/bin/${cmd}`,
    latestCliVersion: async () => null,
    reachPaths: async () => ({ home: "/Users/me", userCache: "/var/folders/xx/C" }),
    mcpList: async (ai, _opts) => fakeServers
      .filter(({ source }) => ai === "claude" || source !== "connector")
      .map((server) => ({ ...server, on: !disabled.get(ai)?.has(server.name) })),
    mcpDisabled: async (ai) => [...(disabled.get(ai) ?? [])].sort(),
    mcpSet: async (ai, name, on) => {
      const names = disabled.get(ai) ?? new Set<string>();
      if (on) names.delete(name);
      else names.add(name);
      disabled.set(ai, names);
      return [...names].sort();
    },
    hooksGet: async (ai) => hooks.get(ai) ?? true,
    hooksSet: async (ai, on) => { hooks.set(ai, on); },
    codexHooksPending: async () => ({ pending: 0, names: [] }),
    syncRules: async () => [],
    pickFolder: async () => null,
    pickFiles: async () => [],
    listFiles: async () => [],
    attachFile: async (_folder, source) => `첨부/${source.split("/").pop()}`,
    attachBytes: async (_folder, name) => `첨부/${name}`,
    fixText: async (folder, sinceMs) => { fixed.push({ folder, sinceMs }); return []; },
    folderState: async () => null,
    onDrag: () => () => {},
    runCli: async (run, onLine) => {
      runs.push(run);
      let stopped = false;
      const cancelled = new Promise<void>((resolve) => stops.set(run.runId, () => { stopped = true; resolve(); }));
      const input = new Promise<string>((resolve) => { if (run.keepStdin) inputs.set(run.runId, resolve); });
      try {
        await cli(run, onLine, cancelled, input);
      } finally {
        stops.delete(run.runId);
        inputs.delete(run.runId);
      }
      if (stopped) throw "cancelled";
    },
    cliInput: async (runId, text) => {
      const put = inputs.get(runId);
      if (!put) throw "no_input";
      inputs.delete(runId);
      put(text.trim());
    },
    listSkills: async () => [],
    openLoginUrl: async (url) => {
      if (!url.startsWith("https://accounts.google.com/")) throw "bad_url";
      opened.push(url);
    },
    openWebUrl: async (url) => {
      if (!/^https?:\/\/\S+$/i.test(url)) throw "bad_url";
      opened.push(url);
    },
    browserStatus: async () => ({ ...browser }),
    browserSet: async (on, app) => {
      if (app !== undefined && !browser.apps.some((item) => item.id === app)) throw "no_app";
      if (on === false || (app !== undefined && app !== browser.app)) await backend.browserClear();
      browser = { ...browser, on: on ?? browser.on, app: app ?? browser.app };
      return backend.browserStatus();
    },
    browserOpen: async () => {
      if (!browser.on) throw "off";
      browser.running = true;
    },
    browserDo: async (roomId, step, allowed) => {
      if (!browser.on) return { ok: false, note: "off" };
      if (!rooms.some((r) => r.id === roomId && r.kind !== "sample" && r.folder)) return { ok: false, note: "no_folder" };
      const address = browserOpenAddress(step);
      if (address !== null) {
        const target = classifyBrowserAddress(address);
        if (!target) return { ok: false, note: "bad_url" };
        if (target.kind === "external") {
          const approved = confirms.find((c) => c.id === allowed && c.roomId === roomId && c.kind === "browse" && c.detail === address && c.status === "approved");
          if (approved) approved.status = "running";
          else if (!allows.get(roomId)?.has(`site:${target.host}`)) return { ok: false, note: `need_allow:${target.host}` };
        }
        tabs.set(roomId, address);
        browser.running = true;
      } else if (step === "close") {
        tabs.delete(roomId);
      } else if (!tabs.has(roomId)) {
        return { ok: false, note: "no_tab" };
      }
      return { ok: true, note: tr().record.executed };
    },
    browserLook: async (roomId) => ({ url: tabs.get(roomId) ?? "", title: "", outline: "", console: [] }),
    browserCloseRoom: async (roomId) => { tabs.delete(roomId); },
    browserClear: async () => {
      browser.running = false;
      tabs.clear();
    },
    browserDownloadOpen: async () => { await backend.openWebUrl("https://www.google.com/chrome/"); },
    update: null,
    blockers: null,
    installResult: async (onProgress) => onProgress({ installing: true }),
    checkUpdate: async () => backend.update,
    updateBlockers: async () => backend.blockers ?? { working: false, terms: terms.filter((t) => t.running).length },
    installUpdate: (onProgress) => backend.installResult(onProgress),
    cancel: async (runId) => {
      const stop = stops.get(runId);
      stop?.();
      return !!stop;
    },
    openTerm: async (roomId, _cwd, command) => {
      const t = { id: `term-${terms.length + 1}`, roomId, n: terms.filter((x) => x.roomId === roomId).length + 1, command, running: true, code: null, out: "", written: [] };
      terms.push(t);
      const { out, written, ...info } = t;
      return info;
    },
    listTerms: async (roomId) => terms.filter((t) => t.roomId === roomId).map(({ out, written, ...info }) => info),
    termBuffer: async (id) => ({ data: term(id).out, end: term(id).out.length }),
    writeTerm: async (id, data) => {
      const t = term(id);
      if (!t.running) throw "ended";
      t.written.push(data);
    },
    resizeTerm: async (id) => void term(id),
    closeTerm: async (id) => void terms.splice(terms.indexOf(term(id)), 1),
    onTerm: (fn) => {
      termTaps.add(fn);
      return () => termTaps.delete(fn);
    },
  };
  return backend;
}

export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
