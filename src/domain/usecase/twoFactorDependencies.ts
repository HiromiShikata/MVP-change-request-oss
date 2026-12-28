import type { AuditLogRepository } from "./adapter-interface/repository/auditLogRepository";
import type { SessionRepository } from "./adapter-interface/repository/sessionRepository";
import type { TwoFactorCredentialRepository } from "./adapter-interface/repository/twoFactorCredentialRepository";
import type { TwoFactorLoginChallengeRepository } from "./adapter-interface/repository/twoFactorLoginChallengeRepository";
import type { TwoFactorRecoveryCodeRepository } from "./adapter-interface/repository/twoFactorRecoveryCodeRepository";
import type { UserRepository } from "./adapter-interface/repository/userRepository";
import type { TwoFactorSecretSealer } from "./adapter-interface/twoFactorSecretSealer";

export type TwoFactorDependencies = {
  users: Pick<UserRepository, "findById" | "findByEmail">;
  sessions: Pick<SessionRepository, "create" | "findActorByUserId">;
  twoFactorCredentials: TwoFactorCredentialRepository;
  twoFactorRecoveryCodes: TwoFactorRecoveryCodeRepository;
  twoFactorLoginChallenges: TwoFactorLoginChallengeRepository;
  twoFactorSecretSealer: TwoFactorSecretSealer;
  auditLogs: AuditLogRepository;
  twoFactorIssuer: string;
  now: () => Date;
};
