/**
 * 파일을 고치는 쪽(만들기, 1:1의 AI)이 셸로 닿는 범위. (docs/기술명세.md 4.4, 실측은 docs/CLI_FLAGS.md 15번)
 *
 * 경계는 "사용자에게 위험한 것"에 둔다. 개발 도구가 쓰는 캐시, 임시 폴더, 로컬 소켓, 네트워크는 연다.
 * 그 밖의 사용자 폴더(문서, 사진 등)에 쓰기와 로그인 정보 읽기는 막는다. 지우기, 공개, 결제, 설치는 확인 카드로 묻는다.
 * 네트워크를 열었으므로 로그인 정보는 읽지도 못하게 막는다. 읽은 것을 밖으로 보낼 수 있기 때문이다.
 * 맥에서만 쓴다. 윈도우는 각 CLI의 격리 방식이 달라 예전 범위(방의 폴더 안)를 그대로 둔다.
 */
export type Reach = {
  /** 방의 폴더. */
  folder: string;
  home: string;
  /** 맥의 사용자 캐시 폴더(`getconf DARWIN_USER_CACHE_DIR`). Xcode와 clang이 쓴다. */
  userCache: string | null;
  /** 홈 아래에 깔린 SDK의 폴더(예: flutter는 자기 폴더의 bin/cache에 쓴다). */
  sdks: string[];
};

/** 홈 아래에서 개발 도구가 쓰는 곳. 없는 폴더를 적어도 문제없다(코덱스, 클로드에서 확인). */
const DEV = [
  ".cache", "Library/Caches", "Library/Developer", "Library/Logs",
  ".npm", ".yarn", ".pnpm-store", "Library/pnpm", ".bun",
  ".pub-cache", ".dart-tool", ".flutter",
  ".gradle", ".m2", ".cargo/registry", ".cargo/git", "go/pkg", ".cocoapods",
];

/** 홈 아래의 로그인 정보. 셸로 읽지도 못하게 한다. */
const SECRETS = [
  ".ssh", ".aws", ".gnupg", ".netrc", ".npmrc", ".docker", ".kube", ".azure",
  "Library/Application Support/com.cheng80.agents-office/browser",
  ".config/gh", ".config/gcloud", "Library/Keychains",
  ".claude", ".claude.json", ".codex/auth.json", ".gemini",
];

/** 쓸 수 있는 곳. 방의 폴더, 개발 도구의 캐시, 임시 폴더. */
export const writable = (r: Reach): string[] => [r.folder, ...DEV.map((p) => `${r.home}/${p}`), ...(r.userCache ? [r.userCache] : []), "/private/tmp", ...r.sdks];

/** 읽지 못하는 곳. */
export const secret = (r: Reach): string[] => SECRETS.map((p) => `${r.home}/${p}`);

/** flutter의 실행 파일 경로에서 SDK 폴더를 찾는다. 홈 아래에 깔린 것만 연다. */
export function sdkRoot(bin: string | null, home: string): string | null {
  const m = bin ? /^(.*)\/bin\/flutter$/.exec(bin) : null;
  return m && m[1].startsWith(`${home}/`) ? m[1] : null;
}
