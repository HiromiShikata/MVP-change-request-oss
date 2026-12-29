import type { UserSsoIdentity } from "../../../entity/userSsoIdentity";
export interface UserSsoIdentityRepository {
  findByIssuerAndSubject(
    issuer: string,
    subject: string,
  ): Promise<UserSsoIdentity | null>;
  findByUserIdAndIssuer(
    userId: string,
    issuer: string,
  ): Promise<UserSsoIdentity | null>;
  create(identity: UserSsoIdentity): Promise<void>;
}
