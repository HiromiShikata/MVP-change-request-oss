import { AuthLayout } from "../layout/adapter/presentation/AuthLayout";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import type { Actor } from "../shared/domain/types";
import { SessionCreateForm } from "./adapter/presentation/SessionCreateForm";

export function SessionCreatePage({
  onSignIn,
}: {
  onSignIn: (actor: Actor) => void;
}) {
  const login = useMutation<{ email: string; password: string }>(
    async (input) => {
      onSignIn(await apiRequest<Actor>("POST", "/api/auth/login", input));
      return null;
    },
  );
  return (
    <AuthLayout title="ログイン">
      <SessionCreateForm
        pending={login.pending}
        failure={login.failure}
        onSubmit={login.submit}
      />
    </AuthLayout>
  );
}
