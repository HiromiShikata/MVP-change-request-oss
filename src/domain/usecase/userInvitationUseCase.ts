import { DomainError } from "../entity/domainError";
import {
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import {
  DAY_MILLISECONDS,
  sha256Hex,
  timeAfter,
  tokenGenerate,
} from "../entity/token";
import { hashPassword } from "../password";
import type { UserInvitationDetail } from "./adapter-interface/repository/userInvitationRepository";
import type { Dependencies } from "./dependencies";
import { type SessionIssued, sessionIssue } from "./sessionUseCase";
import { userPasswordValidate } from "./userPasswordUseCase";

export function userInvitationRequireMailer(dependencies: Dependencies): void {
  if (!dependencies.mailer.isAvailable()) {
    throw new DomainError("unavailable", "メール送信が設定されていません");
  }
}

export async function userInvitationSend(
  dependencies: Dependencies,
  target: { tenantId: string; userId: string; email: string },
  invitedByUserId: string,
): Promise<void> {
  userInvitationRequireMailer(dependencies);
  const token = tokenGenerate();
  const now = dependencies.now();
  await dependencies.userInvitations.replace({
    id: crypto.randomUUID(),
    tenantId: target.tenantId,
    userId: target.userId,
    tokenHash: await sha256Hex(token),
    invitedByUserId,
    expiresAt: timeAfter(now, 7 * DAY_MILLISECONDS),
    createdAt: now.toISOString(),
  });
  await dependencies.mailer.sendUserInvitation(
    target.email,
    `${dependencies.origin}/invitations/${token}`,
  );
}

export async function userInvitationFind(
  dependencies: Dependencies,
  token: string,
): Promise<UserInvitationDetail> {
  const invitation = await dependencies.userInvitations.findPending(
    await sha256Hex(token),
    dependencies.now().toISOString(),
  );
  if (!invitation) {
    throw new DomainError("not_found", "招待の URL が無効か期限切れです");
  }
  return invitation;
}

export async function userInvitationAccept(
  dependencies: Dependencies,
  token: string,
  input: { name: string; password: string; agreedToPrivacyPolicy: boolean },
): Promise<SessionIssued> {
  const invitation = await userInvitationFind(dependencies, token);
  if (!input.agreedToPrivacyPolicy) {
    throw new DomainError("invalid", "個人情報の取り扱いへの同意が必要です");
  }
  const name = input.name.trim();
  if (!name) {
    throw new DomainError("invalid", "氏名を入力してください");
  }
  requireTextWithinLimit("氏名", name, ONE_LINE_TEXT_MAX_LENGTH);
  userPasswordValidate(input.password);
  const now = dependencies.now().toISOString();
  const accepted = await dependencies.userInvitations.accept({
    invitationId: invitation.id,
    userId: invitation.userId,
    name,
    passwordHash: await hashPassword(input.password),
    acceptedAt: now,
  });
  if (!accepted) {
    throw new DomainError("not_found", "招待の URL が無効か期限切れです");
  }
  await dependencies.userNotifications.create(
    crypto.randomUUID(),
    invitation.invitedByUserId,
    `${name} さんが招待を受け付けました`,
    now,
  );
  return sessionIssue(dependencies, invitation.userId);
}
