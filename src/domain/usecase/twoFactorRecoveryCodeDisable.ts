import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  twoFactorCredentialIsEnabled,
  twoFactorCredentialRequireUnlocked,
} from "../entity/twoFactorCredential";
import { twoFactorRecoveryCodeHash } from "../entity/twoFactorRecoveryCode";
import { auditLogAppend } from "./auditLogUseCase";
import type { TwoFactorDependencies } from "./twoFactorDependencies";

export async function twoFactorCredentialDisableWithRecoveryCode(
  dependencies: TwoFactorDependencies,
  actor: Actor,
  recoveryCode: string,
): Promise<void> {
  const credential = await dependencies.twoFactorCredentials.findByUserId(
    actor.id,
  );
  if (!credential || !twoFactorCredentialIsEnabled(credential))
    throw new DomainError("not_found", "二要素認証は有効ではありません");
  const now = dependencies.now();
  twoFactorCredentialRequireUnlocked(credential, now);
  const consumed = await dependencies.twoFactorRecoveryCodes.consume(
    actor.id,
    await twoFactorRecoveryCodeHash(recoveryCode),
    now.toISOString(),
  );
  if (!consumed) {
    await dependencies.twoFactorCredentials.recordFailure(actor.id, now);
    throw new DomainError("invalid", "確認コードが違います");
  }
  await dependencies.twoFactorCredentials.delete(actor.id);
  await dependencies.twoFactorRecoveryCodes.deleteAll(actor.id);
  await auditLogAppend(
    { auditLogs: dependencies.auditLogs, now: dependencies.now },
    {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      operation: "two_factor.disable",
      objectType: "TwoFactorCredential",
      objectId: actor.id,
      outcome: "succeeded",
    },
  );
}
