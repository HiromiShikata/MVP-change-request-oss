export type UserInvitationDetail = {
  id: string;
  userId: string;
  email: string;
  name: string;
  tenantName: string;
  invitedByUserId: string;
};

export type UserInvitationCreate = {
  id: string;
  tenantId: string;
  userId: string;
  tokenHash: string;
  invitedByUserId: string;
  expiresAt: string;
  createdAt: string;
};

export type UserInvitationAccept = {
  invitationId: string;
  userId: string;
  name: string;
  passwordHash: string;
  acceptedAt: string;
};

export interface UserInvitationRepository {
  replace(invitation: UserInvitationCreate): Promise<void>;
  findPending(
    tokenHash: string,
    now: string,
  ): Promise<UserInvitationDetail | null>;
  accept(acceptance: UserInvitationAccept): Promise<boolean>;
}
