import type { LegalDocumentVersions } from "../entity/legalDocument";
import type { SignUpApplicationRepository } from "./adapter-interface/repository/signUpApplicationRepository";
import type { UserRepository } from "./adapter-interface/repository/userRepository";
import type { SignUpMailer } from "./adapter-interface/signUpMailer";

export type SignUpApplicationDependencies = {
  users: Pick<UserRepository, "findByEmail">;
  signUpApplications: SignUpApplicationRepository;
  signUpMailer: SignUpMailer;
  origin: string;
  now: () => Date;
  legalDocumentVersions: LegalDocumentVersions;
  hashPassword: (password: string) => Promise<string>;
};
