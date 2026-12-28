import type { UserStatus } from "../../../shared/domain/types";

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  uninvited: "未招待",
  invited: "招待中",
  active: "利用中",
  suspended: "停止",
};
