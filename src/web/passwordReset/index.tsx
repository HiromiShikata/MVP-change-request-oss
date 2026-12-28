import { AuthLayout } from "../layout/adapter/presentation/AuthLayout";
import { apiRequest } from "../shared/adapter/repository/apiClient";
import { useMutation } from "../shared/adapter/repository/useMutation";
import { PasswordResetConfirmForm } from "./adapter/presentation/PasswordResetConfirmForm";
import { PasswordResetRequestForm } from "./adapter/presentation/PasswordResetRequestForm";

export function PasswordResetRequestPage() {
  const request = useMutation<string>(async (email) => {
    await apiRequest("POST", "/api/auth/password-reset", { email });
    return "登録されているアドレスには再設定メールを送りました";
  });
  return (
    <AuthLayout title="パスワードの再設定">
      <PasswordResetRequestForm
        pending={request.pending}
        failure={request.failure}
        message={request.message}
        onSubmit={request.submit}
      />
    </AuthLayout>
  );
}

export function PasswordResetConfirmPage({ token }: { token: string }) {
  const confirm = useMutation<string>(async (password) => {
    await apiRequest("POST", "/api/auth/password-reset/confirm", {
      token,
      password,
    });
    return "パスワードを変更しました。ログインしてください";
  });
  return (
    <AuthLayout title="新しいパスワード">
      <PasswordResetConfirmForm
        pending={confirm.pending}
        failure={confirm.failure}
        message={confirm.message}
        onSubmit={confirm.submit}
      />
    </AuthLayout>
  );
}
