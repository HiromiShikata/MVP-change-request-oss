import { AuthLayout } from "../layout/adapter/presentation/AuthLayout";
import { PrivacyPolicy } from "./adapter/presentation/PrivacyPolicy";

export function PrivacyPolicyPage() {
  return (
    <AuthLayout title="個人情報の取り扱い">
      <PrivacyPolicy />
    </AuthLayout>
  );
}
