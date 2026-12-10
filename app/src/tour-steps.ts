type Step = { title: string; body: string; selectors: string[]; missing?: "skip"; direct?: string };

export const TOUR_STEPS: readonly Step[] = [
  { title: "Agent Office", body: "구독 중인 AI를 한 방에 모아 팀으로 일하게 합니다. 만든 AI와 다른 AI가 검토합니다.", selectors: [] },
  { title: "팀의 대화", body: "한 번 말하면 팀장이 일을 나눕니다. 말풍선마다 AI와 역할이 붙습니다.", selectors: ["#log"] },
  { title: "다른 AI의 검토", body: "만든 AI가 놓친 것을 다른 AI가 잡아냅니다.", selectors: ['#log [data-role="review"]', "#log"] },
  { title: "역할", body: "역할마다 맡을 AI를 고릅니다. 만들기와 검토는 서로 다른 AI가 맡습니다.", selectors: ["#room-roles", "#info-rail"], missing: "skip" },
  { title: "오피스", body: "누르면 AI가 역할마다 일하는 모습을 크게 봅니다.", selectors: [".office.mini"], missing: "skip" },
  { title: "내 AI", body: "연결됨인 AI만 방에서 씁니다. 로그인은 관리에서 합니다.", selectors: ["#my-ais", "#rail-ais"], missing: "skip" },
  { title: "설정과 도움말", body: "글자 크기와 테마는 설정에서, 설명과 이 가이드는 도움말에서 다시 봅니다.", selectors: [".brand .tools"] },
  { title: "새 방", body: "내 일은 새 방에서 시작합니다.", selectors: ["#sample-new", "#new-room"], direct: "누르면 새 방을 만듭니다." },
];
