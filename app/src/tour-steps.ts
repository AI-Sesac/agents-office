import { tr } from "./i18n/lang";
type Step = { title: string; body: string; selectors: string[]; missing?: "skip"; direct?: string };

export const TOUR_STEPS: readonly Step[] = [
  { title: "Agent Office", get body() { return tr().tourSteps.intro; }, selectors: [] },
  { get title() { return tr().tourSteps.chatTitle; }, get body() { return tr().tourSteps.chat; }, selectors: ["#log"] },
  { get title() { return tr().tourSteps.reviewTitle; }, get body() { return tr().tourSteps.review; }, selectors: ['#log [data-role="review"]', "#log"] },
  { get title() { return tr().common.roles; }, get body() { return tr().tourSteps.roles; }, selectors: ["#room-roles", "#info-rail"], missing: "skip" },
  { get title() { return tr().office.title; }, get body() { return tr().tourSteps.office; }, selectors: [".office.mini"], missing: "skip" },
  { get title() { return tr().common.myAis; }, get body() { return tr().tourSteps.myAis; }, selectors: ["#my-ais", "#rail-ais"], missing: "skip" },
  { get title() { return tr().tourSteps.settingsTitle; }, get body() { return tr().tourSteps.settings; }, selectors: [".brand .tools"] },
  { get title() { return tr().common.newRoom; }, get body() { return tr().tourSteps.newRoom; }, selectors: ["#sample-new", "#new-room"], get direct() { return tr().tourSteps.create; } },
];
