import { PageHeading } from "../shared/adapter/presentation/PageHeading";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import type { Actor } from "../shared/domain/types";
import { PasswordChangeForm } from "./adapter/presentation/PasswordChangeForm";
import { ProfileForm } from "./adapter/presentation/ProfileForm";

export function ProfilePage({
  actor,
  onActorChange,
}: {
  actor: Actor;
  onActorChange: (actor: Actor) => void;
}) {
  const profile = useMutation<string>(async (name) => {
    onActorChange(await apiRequest<Actor>("PUT", "/api/profile", { name }));
    return "保存しました";
  });
  const password = useMutation<{
    currentPassword: string;
    newPassword: string;
  }>(async (input) => {
    await apiRequest("PUT", "/api/profile/password", input);
    return "パスワードを変更しました";
  });
  return (
    <>
      <PageHeading title="プロフィール" />
      <ProfileForm
        name={actor.name}
        email={actor.email}
        pending={profile.pending}
        failure={profile.failure}
        message={profile.message}
        onSubmit={profile.submit}
      />
      <PasswordChangeForm
        pending={password.pending}
        failure={password.failure}
        message={password.message}
        onSubmit={password.submit}
      />
    </>
  );
}
