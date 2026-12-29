import { type Actor, actorRequireOwner } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  type SealedSsoClientSecret,
  type SsoConfiguration,
  type SsoConfigurationView,
  ssoEmailDomainAllowed,
  ssoIssuerParse,
} from "../entity/ssoConfiguration";
import {
  pkceCodeChallengeS256,
  pkceCodeVerifierGenerate,
  SSO_SIGN_IN_ATTEMPT_LIFETIME_MILLISECONDS,
} from "../entity/ssoSignInAttempt";
import { sha256Hex, timeAfter, tokenGenerate } from "../entity/token";
import { twoFactorCredentialIsEnabled } from "../entity/twoFactorCredential";
import { TWO_FACTOR_LOGIN_CHALLENGE_LIFETIME_MILLISECONDS } from "../entity/twoFactorLoginChallenge";
import { userEmailNormalize } from "../entity/user";
import type { OpenIdConnectVerifiedClaims } from "./adapter-interface/openIdConnectProvider";
import { auditLogAppend } from "./auditLogUseCase";
import { SESSION_LIFETIME_MILLISECONDS } from "./sessionUseCase";
import type { SsoDependencies } from "./ssoDependencies";

export type SsoConfigurationInput = {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  allowedEmailDomains: string[];
  enabled: boolean;
};
function view(configuration: SsoConfiguration): SsoConfigurationView {
  const { sealedClientSecret: _sealed, ...safe } = configuration;
  return safe;
}
function domains(values: string[]): string[] {
  const normalized = values.map((value) => value.trim().toLowerCase());
  if (
    normalized.some(
      (value) =>
        !value.includes(".") || value.includes("@") || /\s/.test(value),
    )
  )
    throw new DomainError(
      "invalid",
      "許可するメールドメインの形式が正しくありません",
    );
  return [...new Set(normalized)];
}
export async function ssoConfigurationGet(
  dependencies: SsoDependencies,
  actor: Actor,
): Promise<SsoConfigurationView | null> {
  const owner = actorRequireOwner(actor);
  const configuration = await dependencies.ssoConfigurations.findByTenantId(
    owner.tenantId,
  );
  return configuration ? view(configuration) : null;
}
export async function ssoConfigurationSave(
  dependencies: SsoDependencies,
  actor: Actor,
  input: SsoConfigurationInput,
): Promise<SsoConfigurationView> {
  const owner = actorRequireOwner(actor);
  const issuer = ssoIssuerParse(input.issuer);
  const clientId = input.clientId.trim();
  if (!clientId) throw new DomainError("invalid", "clientIdは必須です");
  const allowedEmailDomains = domains(input.allowedEmailDomains);
  if (input.enabled && allowedEmailDomains.length === 0)
    throw new DomainError("invalid", "許可するメールドメインは必須です");
  const existing = await dependencies.ssoConfigurations.findByTenantId(
    owner.tenantId,
  );
  if (!existing && input.clientSecret === null)
    throw new DomainError("invalid", "clientSecretは必須です");
  let sealedClientSecret: SealedSsoClientSecret;
  if (input.clientSecret === null) {
    if (!existing) throw new DomainError("invalid", "clientSecretは必須です");
    sealedClientSecret = existing.sealedClientSecret;
  } else {
    sealedClientSecret = await dependencies.ssoClientSecretSealer.seal(
      input.clientSecret,
    );
  }
  const configuration: SsoConfiguration = {
    tenantId: owner.tenantId,
    issuer,
    clientId,
    sealedClientSecret,
    allowedEmailDomains,
    enabled: input.enabled,
    updatedAt: dependencies.now().toISOString(),
  };
  await dependencies.ssoConfigurations.save(configuration);
  await auditLogAppend(
    { auditLogs: dependencies.auditLogs, now: dependencies.now },
    {
      tenantId: owner.tenantId,
      actorUserId: owner.id,
      operation: "sso.configure",
      objectType: "Tenant",
      objectId: owner.tenantId,
      outcome: "succeeded",
    },
  );
  return view(configuration);
}
export type SsoSignInStart = { authorizationUrl: string };
export async function ssoSignInStart(
  dependencies: SsoDependencies,
  tenantId: string,
  redirectUri: string,
): Promise<SsoSignInStart> {
  const configuration =
    await dependencies.ssoConfigurations.findByTenantId(tenantId);
  if (!configuration?.enabled)
    throw new DomainError("not_found", "SSOの設定が見つかりません");
  const now = dependencies.now();
  const state = tokenGenerate();
  const nonce = tokenGenerate();
  const codeVerifier = pkceCodeVerifierGenerate();
  await dependencies.ssoSignInAttempts.create({
    stateHash: await sha256Hex(state),
    tenantId,
    nonce,
    codeVerifier,
    expiresAt: timeAfter(now, SSO_SIGN_IN_ATTEMPT_LIFETIME_MILLISECONDS),
    consumedAt: null,
    createdAt: now.toISOString(),
  });
  return {
    authorizationUrl:
      await dependencies.openIdConnectProvider.buildAuthorizationUrl({
        issuer: configuration.issuer,
        clientId: configuration.clientId,
        redirectUri,
        state,
        nonce,
        codeChallenge: await pkceCodeChallengeS256(codeVerifier),
      }),
  };
}
export type SsoSignInStep =
  | { kind: "session_issued"; token: string; actor: Actor }
  | { kind: "second_step_required"; challengeToken: string; expiresAt: string };
async function signInFailure(
  dependencies: SsoDependencies,
  tenantId: string | null,
  userId: string | null,
): Promise<never> {
  await auditLogAppend(
    { auditLogs: dependencies.auditLogs, now: dependencies.now },
    {
      tenantId,
      actorUserId: userId,
      operation: "sso.sign_in",
      objectType: "User",
      objectId: userId,
      outcome: "failed",
    },
  );
  throw new DomainError("unauthenticated", "SSO sign-in failed");
}
export async function ssoSignInComplete(
  dependencies: SsoDependencies,
  input: { state: string; code: string; redirectUri: string },
): Promise<SsoSignInStep> {
  const stateHash = await sha256Hex(input.state);
  const attempt =
    await dependencies.ssoSignInAttempts.findByStateHash(stateHash);
  if (!attempt) return signInFailure(dependencies, null, null);
  const now = dependencies.now();
  if (
    !(await dependencies.ssoSignInAttempts.markConsumed(
      stateHash,
      now.toISOString(),
    ))
  )
    return signInFailure(dependencies, attempt.tenantId, null);
  if (Date.parse(attempt.expiresAt) <= now.getTime())
    return signInFailure(dependencies, attempt.tenantId, null);
  const configuration = await dependencies.ssoConfigurations.findByTenantId(
    attempt.tenantId,
  );
  if (!configuration?.enabled)
    return signInFailure(dependencies, attempt.tenantId, null);
  let claims: OpenIdConnectVerifiedClaims;
  try {
    const clientSecret = await dependencies.ssoClientSecretSealer.open(
      configuration.sealedClientSecret,
    );
    claims =
      await dependencies.openIdConnectProvider.exchangeCodeForVerifiedClaims({
        issuer: configuration.issuer,
        clientId: configuration.clientId,
        clientSecret,
        redirectUri: input.redirectUri,
        code: input.code,
        codeVerifier: attempt.codeVerifier,
      });
  } catch {
    return signInFailure(dependencies, attempt.tenantId, null);
  }
  const validClaims =
    claims.issuer === configuration.issuer &&
    claims.audience.includes(configuration.clientId) &&
    (claims.audience.length <= 1 ||
      claims.authorizedParty === configuration.clientId) &&
    Date.parse(claims.expiresAt) > now.getTime() &&
    claims.nonce === attempt.nonce &&
    claims.emailVerified &&
    claims.email !== null &&
    ssoEmailDomainAllowed(claims.email, configuration.allowedEmailDomains);
  if (!validClaims) return signInFailure(dependencies, attempt.tenantId, null);
  if (claims.email === null)
    return signInFailure(dependencies, attempt.tenantId, null);
  let userId: string | null = null;
  const identity = await dependencies.userSsoIdentities.findByIssuerAndSubject(
    configuration.issuer,
    claims.subject,
  );
  if (identity) {
    if (identity.tenantId !== attempt.tenantId)
      return signInFailure(dependencies, attempt.tenantId, identity.userId);
    userId = identity.userId;
  } else {
    const user = await dependencies.users.findByEmail(
      userEmailNormalize(claims.email),
    );
    if (!user || user.tenantId !== attempt.tenantId || user.status !== "active")
      return signInFailure(dependencies, attempt.tenantId, user?.id ?? null);
    if (
      await dependencies.userSsoIdentities.findByUserIdAndIssuer(
        user.id,
        configuration.issuer,
      )
    )
      return signInFailure(dependencies, attempt.tenantId, user.id);
    userId = user.id;
    await dependencies.userSsoIdentities.create({
      tenantId: attempt.tenantId,
      userId,
      issuer: configuration.issuer,
      subject: claims.subject,
      linkedAt: now.toISOString(),
    });
  }
  const user = await dependencies.users.findById(userId);
  if (!user || user.tenantId !== attempt.tenantId || user.status !== "active")
    return signInFailure(dependencies, attempt.tenantId, userId);
  const credential = await dependencies.twoFactorCredentials.findByUserId(
    user.id,
  );
  if (credential && twoFactorCredentialIsEnabled(credential)) {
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
  const token = tokenGenerate();
  await dependencies.sessions.create(
    await sha256Hex(token),
    user.id,
    timeAfter(now, SESSION_LIFETIME_MILLISECONDS),
    now.toISOString(),
  );
  const actor = await dependencies.sessions.findActorByUserId(user.id);
  if (!actor) return signInFailure(dependencies, attempt.tenantId, user.id);
  await auditLogAppend(
    { auditLogs: dependencies.auditLogs, now: dependencies.now },
    {
      tenantId: attempt.tenantId,
      actorUserId: user.id,
      operation: "sso.sign_in",
      objectType: "User",
      objectId: user.id,
      outcome: "succeeded",
    },
  );
  return { kind: "session_issued", token, actor };
}
