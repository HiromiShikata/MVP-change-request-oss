import { DomainError } from "../entity/domainError";
import {
  LEGAL_DOCUMENT_KINDS,
  type LegalDocumentConsentInput,
} from "../entity/legalDocument";
import {
  type SignUpApplication,
  signUpApplicationTokenIsExpired,
  signUpConsentCheck,
  signUpTokenExpiresAt,
} from "../entity/signUpApplication";
import type { Subscription } from "../entity/subscription";
import type { SubscriptionPlanCode } from "../entity/subscriptionPlan";
import { sha256Hex, tokenGenerate } from "../entity/token";
import { userEmailIsValid, userEmailNormalize } from "../entity/user";
import type { UserConsent } from "../entity/userConsent";
import type { SignUpApplicationDependencies } from "./signUpApplicationDependencies";
import { userPasswordValidate } from "./userPasswordUseCase";

export type SignUpApplicationInput = {
  organizationName: string;
  ownerName: string;
  email: string;
  password: string;
  consents: LegalDocumentConsentInput[];
};

export type SignUpApplicationRequestOutcome = "confirmation_sent";

export type SignUpApplicationConfirmOutcome =
  | { outcome: "confirmed"; tenantId: string; ownerUserId: string }
  | { outcome: "invalid_token" }
  | { outcome: "expired" }
  | { outcome: "already_used" }
  | { outcome: "consent_outdated" }
  | { outcome: "already_registered" };

const SIGN_UP_INITIAL_PLAN_CODE: SubscriptionPlanCode = "small";

type SignUpConfirmationToken = {
  token: string;
  tokenHash: string;
  tokenExpiresAt: string;
};

async function signUpConfirmationTokenCreate(
  now: Date,
): Promise<SignUpConfirmationToken> {
  const token = tokenGenerate();
  return {
    token,
    tokenHash: await sha256Hex(token),
    tokenExpiresAt: signUpTokenExpiresAt(now),
  };
}

export async function signUpApplicationRequest(
  dependencies: SignUpApplicationDependencies,
  input: SignUpApplicationInput,
): Promise<SignUpApplicationRequestOutcome> {
  const organizationName = input.organizationName.trim();
  const ownerName = input.ownerName.trim();
  const email = userEmailNormalize(input.email);
  if (!organizationName || !ownerName || !userEmailIsValid(email)) {
    throw new DomainError("invalid", "入力内容を確認してください");
  }
  userPasswordValidate(input.password);
  const consentCheck = signUpConsentCheck(
    input.consents,
    dependencies.legalDocumentVersions,
  );
  if (consentCheck === "missing") {
    throw new DomainError(
      "invalid",
      "利用規約とプライバシーポリシーの両方に同意してください",
    );
  }
  if (consentCheck === "outdated") {
    throw new DomainError(
      "invalid",
      "同意した版が最新ではありません。最新の版を読んで同意してください",
    );
  }
  const now = dependencies.now();
  const nowText = now.toISOString();
  const passwordHash = await dependencies.hashPassword(input.password);
  const confirmation = await signUpConfirmationTokenCreate(now);
  const registeredUser = await dependencies.users.findByEmail(email);
  const application: SignUpApplication = {
    id: crypto.randomUUID(),
    organizationName,
    ownerName,
    email,
    passwordHash,
    consents: LEGAL_DOCUMENT_KINDS.map((documentKind) => ({
      documentKind,
      documentVersion: dependencies.legalDocumentVersions[documentKind],
      consentedAt: nowText,
    })),
    status: "pending",
    tokenHash: confirmation.tokenHash,
    tokenExpiresAt: confirmation.tokenExpiresAt,
    createdAt: nowText,
    confirmedAt: null,
  };
  await dependencies.signUpApplications.savePending(application);
  await dependencies.signUpMailer.enqueue(
    registeredUser
      ? { kind: "alreadyRegistered", recipientEmail: email }
      : {
          kind: "confirmation",
          recipientEmail: email,
          token: confirmation.token,
        },
  );
  return "confirmation_sent";
}

export async function signUpApplicationResend(
  dependencies: SignUpApplicationDependencies,
  email: string,
): Promise<SignUpApplicationRequestOutcome> {
  const normalizedEmail = userEmailNormalize(email);
  if (!userEmailIsValid(normalizedEmail)) {
    return "confirmation_sent";
  }
  const registeredUser = await dependencies.users.findByEmail(normalizedEmail);
  const pending =
    await dependencies.signUpApplications.findPendingByEmail(normalizedEmail);
  const confirmation = await signUpConfirmationTokenCreate(dependencies.now());
  await dependencies.signUpApplications.replaceToken(
    normalizedEmail,
    confirmation.tokenHash,
    confirmation.tokenExpiresAt,
  );
  await dependencies.signUpMailer.enqueue(
    registeredUser
      ? { kind: "alreadyRegistered", recipientEmail: normalizedEmail }
      : pending
        ? {
            kind: "confirmation",
            recipientEmail: normalizedEmail,
            token: confirmation.token,
          }
        : { kind: "none", recipientEmail: normalizedEmail },
  );
  return "confirmation_sent";
}

export async function signUpApplicationConfirm(
  dependencies: SignUpApplicationDependencies,
  token: string,
): Promise<SignUpApplicationConfirmOutcome> {
  const application = await dependencies.signUpApplications.findByTokenHash(
    await sha256Hex(token),
  );
  if (!application) {
    return { outcome: "invalid_token" };
  }
  if (application.status === "confirmed") {
    return { outcome: "already_used" };
  }
  const now = dependencies.now();
  if (signUpApplicationTokenIsExpired(application, now)) {
    return { outcome: "expired" };
  }
  if (
    signUpConsentCheck(
      application.consents,
      dependencies.legalDocumentVersions,
    ) !== "ok"
  ) {
    return { outcome: "consent_outdated" };
  }
  if (await dependencies.users.findByEmail(application.email)) {
    return { outcome: "already_registered" };
  }
  const nowText = now.toISOString();
  const tenantId = crypto.randomUUID();
  const ownerUserId = crypto.randomUUID();
  const consents: UserConsent[] = application.consents.map((consent) => ({
    id: crypto.randomUUID(),
    userId: ownerUserId,
    documentKind: consent.documentKind,
    documentVersion: consent.documentVersion,
    consentedAt: consent.consentedAt,
  }));
  const subscription: Subscription = {
    tenantId,
    planCode: SIGN_UP_INITIAL_PLAN_CODE,
    status: "awaiting_first_payment",
    currentPeriodStartAt: null,
    currentPeriodEndAt: null,
    contractEndedAt: null,
    dataDeletedAt: null,
    notificationIdsAtLastOccurredAt: [],
    lastNotificationOccurredAt: null,
    version: 0,
  };
  const completionResult = await dependencies.signUpApplications.complete({
    applicationId: application.id,
    tenant: {
      tenantId,
      tenantName: application.organizationName,
      ownerRoleId: crypto.randomUUID(),
      ownerUserId,
      ownerName: application.ownerName,
      ownerEmail: application.email,
      createdAt: nowText,
    },
    ownerPasswordHash: application.passwordHash,
    consents,
    subscription,
    confirmedAt: nowText,
  });
  if (completionResult === "already_confirmed") {
    return { outcome: "already_used" };
  }
  return { outcome: "confirmed", tenantId, ownerUserId };
}
