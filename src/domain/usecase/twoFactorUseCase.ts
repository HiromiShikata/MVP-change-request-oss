import type { Actor } from "../entity/actor";
import type { AuditObjectType, AuditOperation } from "../entity/auditLog";
import { DomainError } from "../entity/domainError";
import { sha256Hex, timeAfter, tokenGenerate } from "../entity/token";
import {
  totpMatchStep,
  totpProvisioningUri,
  totpSecretGenerate,
  totpTimeStepAt,
} from "../entity/totp";
import {
  type TwoFactorCredential,
  twoFactorCredentialAcceptsStep,
  twoFactorCredentialAfterSuccess,
  twoFactorCredentialIsEnabled,
  twoFactorCredentialIsLocked,
  twoFactorCredentialRequireUnlocked,
} from "../entity/twoFactorCredential";
import {
  TWO_FACTOR_LOGIN_CHALLENGE_LIFETIME_MILLISECONDS,
  twoFactorLoginChallengeIsOpen,
} from "../entity/twoFactorLoginChallenge";
import {
  twoFactorRecoveryCodeHash,
  twoFactorRecoveryCodesGenerate,
} from "../entity/twoFactorRecoveryCode";
import { userEmailNormalize } from "../entity/user";
import { hashPassword, verifyPassword } from "../password";
import { auditLogAppend } from "./auditLogUseCase";
import type { SessionIssued } from "./sessionUseCase";
import { SESSION_LIFETIME_MILLISECONDS } from "./sessionUseCase";
import type { TwoFactorDependencies } from "./twoFactorDependencies";

const CODE_MISMATCH = "確認コードが違います";
const SECOND_STEP_MISMATCH = "確認コードかリカバリーコードが違います";
const LOGIN_FAILED = "メールアドレスかパスワードが違います";
const CHALLENGE_EXPIRED =
  "二要素認証の確認の期限が切れています。最初からやり直してください";

let absentUserPasswordHash: Promise<string> | null = null;

export type TwoFactorSetupStarted = {
  secretBase32: string;
  provisioningUri: string;
};

export type TwoFactorRecoveryCodesIssued = { recoveryCodes: string[] };

export type TwoFactorSecondFactor =
  { kind: "totp"; code: string } | { kind: "recovery_code"; code: string };

export type SessionCreateStep =
  | { kind: "session_issued"; token: string; actor: Actor }
  | { kind: "second_step_required"; challengeToken: string; expiresAt: string };

async function auditTwoFactor(
  dependencies: TwoFactorDependencies,
  entry: {
    tenantId: string | null;
    actorUserId: string | null;
    operation: AuditOperation;
    objectType: AuditObjectType;
    objectId: string | null;
    outcome: "succeeded" | "failed";
  },
): Promise<void> {
  await auditLogAppend(
    { auditLogs: dependencies.auditLogs, now: dependencies.now },
    entry,
  );
}

async function requireCredential(
  dependencies: TwoFactorDependencies,
  userId: string,
): Promise<TwoFactorCredential> {
  const credential =
    await dependencies.twoFactorCredentials.findByUserId(userId);
  if (!credential) {
    throw new DomainError("not_found", "二要素認証の設定が見つかりません");
  }
  return credential;
}

async function acceptAuthenticatorCode(
  dependencies: TwoFactorDependencies,
  credential: TwoFactorCredential,
  code: string,
  now: Date,
): Promise<{ accepted: TwoFactorCredential | null; replayed: boolean }> {
  const secretBase32 = await dependencies.twoFactorSecretSealer.open(
    credential.sealedSecret,
  );
  const timeStep = await totpMatchStep(secretBase32, code, totpTimeStepAt(now));
  if (
    timeStep === null ||
    !twoFactorCredentialAcceptsStep(credential, timeStep)
  ) {
    await dependencies.twoFactorCredentials.recordFailure(
      credential.userId,
      now,
    );
    return { accepted: null, replayed: false };
  }
  const applied = await dependencies.twoFactorCredentials.tryAcceptTimeStep(
    credential.userId,
    timeStep,
  );
  if (!applied) return { accepted: null, replayed: true };
  return {
    accepted: twoFactorCredentialAfterSuccess(credential, timeStep),
    replayed: false,
  };
}

async function acceptRecoveryCode(
  dependencies: TwoFactorDependencies,
  credential: TwoFactorCredential,
  code: string,
  now: Date,
): Promise<{ accepted: TwoFactorCredential | null; replayed: boolean }> {
  const consumed = await dependencies.twoFactorRecoveryCodes.consume(
    credential.userId,
    await twoFactorRecoveryCodeHash(code),
    now.toISOString(),
  );
  if (!consumed) {
    await dependencies.twoFactorCredentials.recordFailure(
      credential.userId,
      now,
    );
    return { accepted: null, replayed: false };
  }
  await dependencies.twoFactorCredentials.resetFailures(credential.userId);
  return {
    accepted: twoFactorCredentialAfterSuccess(
      credential,
      credential.lastUsedTimeStep,
    ),
    replayed: false,
  };
}

export async function twoFactorCredentialSetupStart(
  dependencies: TwoFactorDependencies,
  actor: Actor,
): Promise<TwoFactorSetupStarted> {
  const now = dependencies.now();
  const previous = await dependencies.twoFactorCredentials.findByUserId(
    actor.id,
  );
  if (previous && twoFactorCredentialIsEnabled(previous)) {
    throw new DomainError("conflict", "二要素認証は既に有効です");
  }
  const secretBase32 = totpSecretGenerate();
  const credential: TwoFactorCredential = {
    userId: actor.id,
    sealedSecret: await dependencies.twoFactorSecretSealer.seal(secretBase32),
    enabledAt: null,
    lastUsedTimeStep: null,
    failedAttemptCount: previous?.failedAttemptCount ?? 0,
    lockedUntil: previous?.lockedUntil ?? null,
    createdAt: now.toISOString(),
  };
  await dependencies.twoFactorCredentials.save(credential);
  await auditTwoFactor(dependencies, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    operation: "two_factor.setup",
    objectType: "TwoFactorCredential",
    objectId: actor.id,
    outcome: "succeeded",
  });
  return {
    secretBase32,
    provisioningUri: totpProvisioningUri(
      dependencies.twoFactorIssuer,
      actor.email,
      secretBase32,
    ),
  };
}

export async function twoFactorCredentialSetupConfirm(
  dependencies: TwoFactorDependencies,
  actor: Actor,
  code: string,
): Promise<TwoFactorRecoveryCodesIssued> {
  const credential = await requireCredential(dependencies, actor.id);
  if (twoFactorCredentialIsEnabled(credential)) {
    throw new DomainError("conflict", "二要素認証は既に有効です");
  }
  const now = dependencies.now();
  twoFactorCredentialRequireUnlocked(credential, now);
  const accepted = await acceptAuthenticatorCode(
    dependencies,
    credential,
    code,
    now,
  );
  if (!accepted.accepted) {
    throw new DomainError("invalid", CODE_MISMATCH);
  }
  const recoveryCodes = twoFactorRecoveryCodesGenerate();
  await dependencies.twoFactorRecoveryCodes.replaceAll(
    actor.id,
    await Promise.all(
      recoveryCodes.map((recoveryCode) =>
        twoFactorRecoveryCodeHash(recoveryCode),
      ),
    ),
  );
  await dependencies.twoFactorCredentials.save({
    ...accepted.accepted,
    enabledAt: now.toISOString(),
  });
  await auditTwoFactor(dependencies, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    operation: "two_factor.confirm",
    objectType: "TwoFactorCredential",
    objectId: actor.id,
    outcome: "succeeded",
  });
  return { recoveryCodes };
}

export async function twoFactorCredentialDisable(
  dependencies: TwoFactorDependencies,
  actor: Actor,
  code: string,
): Promise<void> {
  const credential = await requireCredential(dependencies, actor.id);
  if (!twoFactorCredentialIsEnabled(credential)) {
    throw new DomainError("not_found", "二要素認証は有効ではありません");
  }
  const now = dependencies.now();
  twoFactorCredentialRequireUnlocked(credential, now);
  const accepted = await acceptAuthenticatorCode(
    dependencies,
    credential,
    code,
    now,
  );
  if (!accepted.accepted) {
    throw new DomainError("invalid", CODE_MISMATCH);
  }
  await dependencies.twoFactorRecoveryCodes.deleteAll(actor.id);
  await dependencies.twoFactorCredentials.delete(actor.id);
  await auditTwoFactor(dependencies, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    operation: "two_factor.disable",
    objectType: "TwoFactorCredential",
    objectId: actor.id,
    outcome: "succeeded",
  });
}

async function issueSession(
  dependencies: TwoFactorDependencies,
  userId: string,
  now: Date,
): Promise<SessionIssued> {
  const actor = await dependencies.sessions.findActorByUserId(userId);
  if (!actor) {
    throw new DomainError("unauthenticated", LOGIN_FAILED);
  }
  const token = tokenGenerate();
  await dependencies.sessions.create(
    await sha256Hex(token),
    userId,
    timeAfter(now, SESSION_LIFETIME_MILLISECONDS),
    now.toISOString(),
  );
  return { actor, token };
}

export async function sessionCreateWithTwoFactor(
  dependencies: TwoFactorDependencies,
  email: string,
  password: string,
): Promise<SessionCreateStep> {
  const now = dependencies.now();
  const user = await dependencies.users.findByEmail(userEmailNormalize(email));
  absentUserPasswordHash ??= hashPassword(tokenGenerate());
  const matched = await verifyPassword(
    password,
    user?.passwordHash ?? (await absentUserPasswordHash),
  );
  if (!user || !matched || user.status !== "active") {
    await auditTwoFactor(dependencies, {
      tenantId: user?.tenantId ?? null,
      actorUserId: user?.id ?? null,
      operation: "session.create",
      objectType: "User",
      objectId: user?.id ?? null,
      outcome: "failed",
    });
    throw new DomainError("unauthenticated", LOGIN_FAILED);
  }
  const credential = await dependencies.twoFactorCredentials.findByUserId(
    user.id,
  );
  if (!credential || !twoFactorCredentialIsEnabled(credential)) {
    const issued = await issueSession(dependencies, user.id, now);
    await auditTwoFactor(dependencies, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      operation: "session.create",
      objectType: "User",
      objectId: user.id,
      outcome: "succeeded",
    });
    return { kind: "session_issued", token: issued.token, actor: issued.actor };
  }
  const challengeToken = tokenGenerate();
  const expiresAt = timeAfter(
    now,
    TWO_FACTOR_LOGIN_CHALLENGE_LIFETIME_MILLISECONDS,
  );
  await dependencies.twoFactorLoginChallenges.create({
    tokenHash: await sha256Hex(challengeToken),
    userId: user.id,
    expiresAt,
    consumedAt: null,
    createdAt: now.toISOString(),
  });
  return { kind: "second_step_required", challengeToken, expiresAt };
}

export async function sessionCompleteTwoFactor(
  dependencies: TwoFactorDependencies,
  challengeToken: string,
  secondFactor: TwoFactorSecondFactor,
): Promise<SessionIssued> {
  const now = dependencies.now();
  const challenge = await dependencies.twoFactorLoginChallenges.findByTokenHash(
    await sha256Hex(challengeToken),
  );
  if (!challenge || !twoFactorLoginChallengeIsOpen(challenge, now)) {
    if (challenge) {
      const user = await dependencies.users.findById(challenge.userId);
      if (user) {
        await auditTwoFactor(dependencies, {
          tenantId: user.tenantId,
          actorUserId: user.id,
          operation: "session.complete_two_factor",
          objectType: "User",
          objectId: user.id,
          outcome: "failed",
        });
      }
    }
    throw new DomainError("unauthenticated", CHALLENGE_EXPIRED);
  }
  const user = await dependencies.users.findById(challenge.userId);
  if (!user) {
    throw new DomainError("unauthenticated", CHALLENGE_EXPIRED);
  }
  const recordFailure = async (error: DomainError): Promise<DomainError> => {
    await auditTwoFactor(dependencies, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      operation: "session.complete_two_factor",
      objectType: "User",
      objectId: user.id,
      outcome: "failed",
    });
    return error;
  };
  const credential = await dependencies.twoFactorCredentials.findByUserId(
    challenge.userId,
  );
  if (
    user.status !== "active" ||
    credential === null ||
    !twoFactorCredentialIsEnabled(credential)
  ) {
    throw await recordFailure(
      new DomainError("unauthenticated", CHALLENGE_EXPIRED),
    );
  }
  if (twoFactorCredentialIsLocked(credential, now)) {
    throw await recordFailure(
      new DomainError(
        "unavailable",
        "確認コードの失敗が続いたため、しばらく待ってから再度お試しください",
      ),
    );
  }
  const accepted =
    secondFactor.kind === "totp"
      ? await acceptAuthenticatorCode(
          dependencies,
          credential,
          secondFactor.code,
          now,
        )
      : await acceptRecoveryCode(
          dependencies,
          credential,
          secondFactor.code,
          now,
        );
  if (!accepted.accepted) {
    if (accepted.replayed) {
      throw await recordFailure(
        new DomainError("unauthenticated", CHALLENGE_EXPIRED),
      );
    }
    throw await recordFailure(new DomainError("invalid", SECOND_STEP_MISMATCH));
  }
  if (secondFactor.kind === "totp") {
    await dependencies.twoFactorCredentials.resetFailures(credential.userId);
  }
  const marked = await dependencies.twoFactorLoginChallenges.markConsumed(
    challenge.tokenHash,
    now.toISOString(),
  );
  if (!marked) {
    throw await recordFailure(
      new DomainError("unauthenticated", CHALLENGE_EXPIRED),
    );
  }
  const issued = await issueSession(dependencies, user.id, now);
  await auditTwoFactor(dependencies, {
    tenantId: user.tenantId,
    actorUserId: user.id,
    operation: "session.complete_two_factor",
    objectType: "User",
    objectId: user.id,
    outcome: "succeeded",
  });
  return issued;
}
