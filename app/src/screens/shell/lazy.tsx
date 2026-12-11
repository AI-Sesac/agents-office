import { lazy } from "react";

// 오피스는 3D 그리기 도구가 커서, 처음 열 때 따로 불러온다.
export const Office = lazy(() => import("../../office/Office"));
export const Terminals = lazy(() => import("../terminal/Terminals"));
