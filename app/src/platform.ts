/** 앱 창이 윈도우에서 도는지. */
export const ON_WINDOWS = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

export const MOD_KEY = ON_WINDOWS ? "Ctrl" : "⌘";
