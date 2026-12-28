import { AuthLayout } from "../layout/adapter/presentation/AuthLayout";
import { DataState } from "../shared/adapter/presentation/DataState";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { useResource } from "../shared/adapter/repository/useResource";
import type { Actor } from "../shared/domain/types";
import {
  UserInvitationAcceptForm,
  type UserInvitationView,
} from "./adapter/presentation/UserInvitationAcceptForm";

export function UserInvitationAcceptPage({
  token,
  onSignIn,
}: {
  token: string;
  onSignIn: (actor: Actor) => void;
}) {
  const invitation = useResource<UserInvitationView>(
    `/api/invitations/${token}`,
  );
  const accept = useMutation<{
    name: string;
    password: string;
    agreedToPrivacyPolicy: boolean;
  }>(async (input) => {
    onSignIn(
      await apiRequest<Actor>(
        "POST",
        `/api/invitations/${token}/accept`,
        input,
      ),
    );
    return null;
  });
  return (
    <AuthLayout title="招待の受け付け">
      {invitation.data ? (
        <UserInvitationAcceptForm
          invitation={invitation.data}
          pending={accept.pending}
          failure={accept.failure}
          onSubmit={accept.submit}
        />
      ) : (
        <DataState
          loading
          error={invitation.error}
          empty={false}
          emptyText=""
        />
      )}
    </AuthLayout>
  );
}
