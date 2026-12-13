import type { PermissionLevel, ThreadRole } from "./api";
import { t } from "./strings";

/** A Role's permission level in words, or null for the one that adds nothing to the rules. */
export const levelWord = (level: PermissionLevel | undefined): string | null =>
  level === "ask" ? t("roles.level.ask") : level === "plan" ? t("roles.level.plan") : null;

/** A Thread's Role as every surface names it: with the level it was launched at, if stricter. */
export const roleLabel = (role: ThreadRole): string =>
  [role.name, levelWord(role.permission)].filter(Boolean).join(" · ");
