export function shortcuts(windows: boolean) {
  const mod = windows ? "Ctrl" : "⌘";
  return [
    { group: "창", label: "설정 열기/닫기", keys: [[mod, ","]] },
    { group: "창", label: "창 닫기", keys: [["Esc"]] },
    { group: "화면", label: "글자 크게", keys: [[mod, "+"]] },
    { group: "화면", label: "글자 작게", keys: [[mod, "-"]] },
    { group: "화면", label: "글자 100%", keys: [[mod, "0"]] },
    { group: "화면", label: "오피스에서 대화로", keys: [["Esc"]] },
    { group: "입력칸", label: "보내기", keys: [["Enter"]] },
    { group: "입력칸", label: "줄 바꿈", keys: [["Shift", "Enter"]] },
    { group: "입력칸", label: "제안 넣기(빈 입력칸)", keys: [["Tab"]] },
    { group: "입력칸", label: "스킬 목록 (맨 앞)", keys: [["/"]] },
    { group: "입력칸", label: "방 폴더의 파일 목록", keys: [["@"]] },
    { group: "입력칸", label: "목록에서 고르기", keys: [["↑", "↓", "Enter"], ["↑", "↓", "Tab"]] },
    { group: "입력칸", label: "답글 취소", keys: [["Esc"]] },
    { group: "대화", label: "답 멈추기", keys: [["Esc"]] },
  ];
}
