import type { SignUpApplication } from "../../../entity/signUpApplication";
import type { Subscription } from "../../../entity/subscription";
import type { UserConsent } from "../../../entity/userConsent";
import type { TenantWithOwner } from "./tenantRepository";

export type SignUpApplicationCompletion = {
  applicationId: string;
  tenant: TenantWithOwner;
  ownerPasswordHash: string;
  consents: UserConsent[];
  subscription: Subscription;
  confirmedAt: string;
};

export type SignUpApplicationCompletionResult =
  "completed" | "already_confirmed";

export interface SignUpApplicationRepository {
  savePending(application: SignUpApplication): Promise<void>;
  findPendingByEmail(email: string): Promise<SignUpApplication | null>;
  findByTokenHash(tokenHash: string): Promise<SignUpApplication | null>;
  replaceToken(
    email: string,
    tokenHash: string,
    tokenExpiresAt: string,
  ): Promise<void>;
  complete(
    completion: SignUpApplicationCompletion,
  ): Promise<SignUpApplicationCompletionResult>;
}
