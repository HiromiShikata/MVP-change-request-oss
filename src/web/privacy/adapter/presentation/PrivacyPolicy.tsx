export function PrivacyPolicy() {
  const items = [
    {
      title: "取得する情報",
      body: "氏名、メールアドレス、所属する組織、ロール、ログインと操作の記録を取得します。",
    },
    {
      title: "利用目的",
      body: "利用者の認証、権限の管理、通知と招待の送信、サービスの運営と不正利用の防止に使います。",
    },
    {
      title: "取り扱い",
      body: "利用目的の範囲を超えて使わず、法令に基づく場合を除いて本人の同意なく第三者に提供しません。パスワードはハッシュ化して保存します。",
    },
    {
      title: "開示と削除",
      body: "開示、訂正、削除の依頼は、テナントの Owner にご連絡ください。",
    },
  ];
  return (
    <dl className="grid gap-4 text-sm">
      {items.map((item) => (
        <div key={item.title} className="grid gap-1">
          <dt className="font-semibold">{item.title}</dt>
          <dd>{item.body}</dd>
        </div>
      ))}
    </dl>
  );
}
