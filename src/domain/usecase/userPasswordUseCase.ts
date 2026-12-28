import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  HOUR_MILLISECONDS,
  sha256Hex,
  timeAfter,
  tokenGenerate,
} from "../entity/token";
import { PASSWORD_MINIMUM_LENGTH, userEmailNormalize } from "../entity/user";
import { hashPassword, verifyPassword } from "../password";
import type { Dependencies } from "./dependencies";

export function userPasswordValidate(password: string): void {
  if (password.length < PASSWORD_MINIMUM_LENGTH) {
    throw new DomainError(
      "invalid",
      `パスワードは ${PASSWORD_MINIMUM_LENGTH} 文字以上にしてください`,
    );
  }
}

export async function userPasswordResetRequest(
  dependencies: Dependencies,
  email: string,
): Promise<void> {
  if (!dependencies.mailer.isAvailable()) {
    throw new DomainError("unavailable", "メール送信が設定されていません");
  }
  const user = await dependencies.users.findByEmail(userEmailNormalize(email));
  if (user?.status !== "active") {
    return;
  }
  const token = tokenGenerate();
  const now = dependencies.now();
  await dependencies.passwordResetTokens.create(
    crypto.randomUUID(),
    user.id,
    await sha256Hex(token),
    timeAfter(now, HOUR_MILLISECONDS),
    now.toISOString(),
  );
  await dependencies.mailer.sendPasswordReset(
    user.email,
    `${dependencies.origin}/password-reset/${token}`,
  );
}

export async function userPasswordResetConfirm(
  dependencies: Dependencies,
  token: string,
  password: string,
): Promise<void> {
  userPasswordValidate(password);
  const userId = await dependencies.passwordResetTokens.consume(
    await sha256Hex(token),
    dependencies.now().toISOString(),
  );
  if (!userId) {
    throw new DomainError("invalid", "再設定の URL が無効か期限切れです");
  }
  await dependencies.users.updatePasswordHash(
    userId,
    await hashPassword(password),
  );
  await dependencies.sessions.deleteByUserId(userId);
}

export async function userPasswordChange(
  dependencies: Dependencies,
  actor: Actor,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  userPasswordValidate(newPassword);
  const user = await dependencies.users.findById(actor.id);
  if (
    !user?.passwordHash ||
    !(await verifyPassword(currentPassword, user.passwordHash))
  ) {
    throw new DomainError("invalid", "現在のパスワードが違います");
  }
  await dependencies.users.updatePasswordHash(
    actor.id,
    await hashPassword(newPassword),
  );
}
