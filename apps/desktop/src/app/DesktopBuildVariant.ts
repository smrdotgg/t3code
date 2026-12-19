declare const __T3CODE_BUILD_VARIANT__: string | undefined;

export type DesktopBuildVariant = "standard" | "bun-aot";

export const desktopBuildVariant: DesktopBuildVariant =
  typeof __T3CODE_BUILD_VARIANT__ !== "undefined" && __T3CODE_BUILD_VARIANT__ === "bun-aot"
    ? "bun-aot"
    : "standard";

export const isBunAotBuildVariant = desktopBuildVariant === "bun-aot";

export const DESKTOP_APP_BASE_NAME = isBunAotBuildVariant ? "T3 Code Bun" : "T3 Code";
export const DESKTOP_APP_ID = isBunAotBuildVariant
  ? "com.smrdotgg.t3code.bun"
  : "com.t3tools.t3code";
export const DESKTOP_APP_ID_DEV = isBunAotBuildVariant
  ? "com.smrdotgg.t3code.bun.dev"
  : "com.t3tools.t3code.dev";
export const DESKTOP_DEFAULT_HOME_DIR_NAME = isBunAotBuildVariant ? ".t3-bun" : ".t3";
export const DESKTOP_USER_DATA_DIR_NAME = isBunAotBuildVariant ? "t3code-bun-v2" : "t3code-v2";
export const DESKTOP_USER_DATA_DEV_DIR_NAME = isBunAotBuildVariant
  ? "t3code-bun-dev"
  : "t3code-dev";
export const DESKTOP_DEFAULT_BACKEND_PORT = isBunAotBuildVariant ? 4773 : 3773;
export const DESKTOP_LINUX_ENTRY_NAME = isBunAotBuildVariant
  ? "com.smrdotgg.T3CodeBun.desktop"
  : "com.t3tools.T3Code.desktop";
export const DESKTOP_LINUX_DEV_ENTRY_NAME = isBunAotBuildVariant
  ? "com.smrdotgg.T3CodeBun.Development.desktop"
  : "com.t3tools.T3Code.Development.desktop";
