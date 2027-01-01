# 改修依頼管理 ドメインモデル

製品「改修依頼管理」の ドメインモデルです。顧客からの改修依頼を、テナントが登録した仕様書と過去の改修記録を材料に AI が整理し、技術者が項目ごとに確かめて確定するまでを扱います。

## 設計の前提

- テナントのデータ（顧客、導入システム、資料、組織、ユーザー）は、テナントごとに持ちます。業種や既存の基幹システムの製品名は、顧客、導入システム、資料として登録するデータであり、製品の型ではありません。
- SuperAdmin はテナントに属さず、全テナントを扱います。SuperAdmin はテナントの資料と依頼の本文を閲覧しません。
- 決め打ちのロールは SuperAdmin と Owner の 2 つだけです。ほかのロールは、テナントの Owner が画面で作り、権限範囲を割り当てます。
- 権限は、エンティティと操作の組合せではなく、業務上のまとまった権限範囲（PermissionScope）として定義し、ロールに割り当てます。
- 資料の取り込み、根拠の検索、下書きの作成の実行者は、それぞれプログラム、プログラム、AI です。AI が作った下書きは、技術者が確定するまで確定の状態になりません。

## ユーザーストーリーとエンティティの対応

| ロール                       | 対応するエンティティ                                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SuperAdmin（固定）           | Tenant、User（tenantId を持たない）                                                                                                                                                                              |
| Owner（固定）                | Tenant の設定、User、UserInvitation、Role、UserRole、Organization、UserOrganization、UserViewableOrganization、FileImport、Customer、CustomerSystem、Document、DocumentSection、ChangeRequest、ChangeRequestItem |
| Owner が作るロール           | Role、RolePermissionScope、RoleCustomer                                                                                                                                                                          |
| 利用者（全ロール）           | TwoFactorCredential、TwoFactorRecoveryCode、TwoFactorLoginChallenge（自分の設定だけを扱う）                                                                                                                      |
| Owner（監査）                | AuditLog（自分のテナントの記録を期間、利用者、操作で絞って読む）                                                                                                                                                 |
| 申込みをする訪問者（未登録） | SignUpApplication。確認後に Tenant、User（Owner）、UserConsent が作られる                                                                                                                                        |

## erDiagram

```mermaid
erDiagram
    Tenant ||--o{ User : has
    Tenant ||--o| Subscription : has
    Subscription }o--|| SubscriptionPlan : uses
    Tenant ||--o{ UserInvitation : issues
    Tenant ||--o{ Role : defines
    Tenant ||--o{ Organization : has
    Tenant ||--o{ FileImport : runs
    Tenant ||--o{ Customer : serves
    Tenant ||--o{ Document : owns
    Tenant ||--o{ ChangeRequest : owns
    User ||--o{ UserRole : has
    Role ||--o{ UserRole : assigned
    Role ||--o{ RolePermissionScope : has
    PermissionScope ||--o{ RolePermissionScope : granted
    Role ||--o{ RoleCustomer : limited
    Customer ||--o{ RoleCustomer : allowed
    User ||--o{ UserOrganization : belongs
    Organization ||--o{ UserOrganization : includes
    User ||--o{ UserViewableOrganization : views
    Organization ||--o{ UserViewableOrganization : viewed
    FileImport |o--o{ Organization : creates
    FileImport |o--o{ User : creates
    Customer ||--o{ CustomerSystem : uses
    Document |o--o{ DocumentCustomerSystem : linked
    CustomerSystem |o--o{ DocumentCustomerSystem : linked
    Document ||--o{ DocumentSection : contains
    CustomerSystem |o--o{ ChangeRequest : receives
    User |o--o{ ChangeRequest : assigned
    ChangeRequest ||--o{ ChangeRequestItem : contains
    ChangeRequestItem ||--o{ ChangeRequestItemDocumentSection : cites
    DocumentSection ||--o{ ChangeRequestItemDocumentSection : cited
    ChangeRequest ||--o{ ChangeRequestHistory : records
    User ||--o{ UserNotification : receives
    User |o--o| TwoFactorCredential : enables
    User ||--o{ TwoFactorRecoveryCode : holds
    User ||--o{ TwoFactorLoginChallenge : issues
    Tenant ||--o| SsoConfiguration : configures
    User ||--o{ UserSsoIdentity : links
    Tenant ||--o{ UserSsoIdentity : owns
    Tenant ||--o{ SsoSignInAttempt : scopes
    Tenant ||--o{ AuditLog : records
    User |o--o{ AuditLog : acts
    User ||--o{ UserConsent : consents
    SignUpApplication |o--o| Tenant : creates
    SignUpApplication |o--o| User : creates
    SignUpApplication |o--o| Subscription : creates
    User ||--o{ ChangeRequestHistory : operates

    Tenant {
        string id
        string name
        string aiModel
        int monthlyUsageLimit
    }
    Subscription {
        string tenantId
        string planCode
        string status
        datetime currentPeriodStartAt
        datetime currentPeriodEndAt
        datetime contractEndedAt
        datetime dataDeletedAt
        int version
    }
    SubscriptionPlan {
        string code
        int taxIncludedPriceJpy
        int userLimit
        int monthlyAiDraftLimit
    }
    User {
        string id
        string name
        string email
        string status
    }
    UserInvitation {
        string email
        datetime expiresAt
        datetime acceptedAt
    }
    Role {
        string id
        string name
        boolean fixed
    }
    PermissionScope {
        string code
        string name
    }
    UserRole {
        string id
        datetime assignedAt
    }
    RolePermissionScope {
        string id
    }
    RoleCustomer {
        string id
    }
    Organization {
        string id
        string name
        string code
    }
    UserOrganization {
        string id
        boolean isPrimary
    }
    UserViewableOrganization {
        string id
    }
    FileImport {
        string id
        string kind
        string fileName
        string sha256
        string status
        datetime importedAt
    }
    Customer {
        string id
        string name
        string status
    }
    CustomerSystem {
        string id
        string name
        string product
        string version
    }
    DocumentCustomerSystem {
        string id
    }
    Document {
        string id
        string title
        string kind
        string sourceUrl
        string sha256
        string ingestStatus
    }
    DocumentSection {
        string id
        string location
        string body
    }
    ChangeRequest {
        string id
        string title
        string body
        date receivedOn
        string status
    }
    ChangeRequestItem {
        string id
        string category
        string content
        string reviewStatus
        float effortDays
    }
    ChangeRequestItemDocumentSection {
        string id
    }
    ChangeRequestHistory {
        string action
        datetime occurredAt
    }
    UserNotification {
        string message
        datetime readAt
    }
    TwoFactorCredential {
        string sealedSecret "暗号化して保存"
        datetime enabledAt
        int lastUsedTimeStep
        int failedAttemptCount
        datetime lockedUntil
    }
    TwoFactorRecoveryCode {
        string codeHash "SHA-256 のハッシュだけを保存"
        datetime usedAt
    }
    SsoConfiguration {
        string tenantId
        string issuer
        string clientId
        string allowedEmailDomains
        boolean enabled
        datetime updatedAt
    }
    UserSsoIdentity {
        string tenantId
        string userId
        string issuer
        string subject
        datetime linkedAt
    }
    SsoSignInAttempt {
        string stateHash
        string tenantId
        string nonce
        string codeVerifier
        datetime expiresAt
        datetime consumedAt
        datetime createdAt
    }
    TwoFactorLoginChallenge {
        string tokenHash "SHA-256 のハッシュだけを保存"
        datetime expiresAt
        datetime consumedAt
    }
    AuditLog {
        string operation
        string objectType
        string objectId
        string outcome
        datetime occurredAt
    }
    SignUpApplication {
        string id
        string organizationName
        string ownerName
        string email
        string passwordHash
        string status
        string tokenHash
        datetime tokenExpiresAt
        datetime createdAt
        datetime confirmedAt
    }
    UserConsent {
        string id
        string documentKind
        string documentVersion
        datetime consentedAt
    }
```

## エンティティの定義

各行は、そのエンティティが何を表すかを 1 行で示します。空欄にできる値は、定義の中で「空」と書いています。

- Tenant: データの境界。AI、取り込み、利用上限の設定を持つ利用組織。最初のテナントはExample Co., Ltd.です。
- SubscriptionPlan: 月額の料金プラン。small は税込 33,000 円・5 ユーザー・月 100 AI 下書き、middle は税込 88,000 円・20 ユーザー・月 500 件、large は税込 165,000 円・50 ユーザー・月 1,500 件です。税抜額は税込額を 1.1 で割って求めます。
- Subscription: テナントの月額契約。状態は初回支払い待ち、利用中、支払い失敗による停止、期間末解約予約、終了です。初回支払いの通知で直ちに利用可能になり、更新失敗で停止し、後の成功通知で復旧します。解約予約中は支払い済み期間の末まで利用でき、末日に終了します。支払い済み期間の返金はありません。支払い成功の通知は支払われたプランを持ち、契約のプランはそれに合わせます。同じ通知の再送と古い通知は無視します。
- 終了した契約は、その後に支払い成功の通知を受けても有効に戻らず、終了のままです。
- 決済の通知は、適用した、受け取り済み、署名が正しくない、関係しない、の 4 つに分けて返します。署名の誤りは拒み、受け取り済みと関係しない通知は成功として答えます。古い通知は適用せず、関係しないものとして返します。
- 決済の戻り先（成功と取り消し）と請求情報の戻り先は、設定された公開のオリジンから作ります。リクエストの値は使いません。
- 請求情報は、契約の状態、プラン（小規模、標準、大規模）、税込と税抜の額、上限、利用者数、契約期間内の AI 下書き数、期間末、終了日、削除期限を返します。契約のないテナントは「契約なし」を返します。
- Subscription のない Tenant は製品の操作（利用、ユーザーの追加・招待、AI 下書き）を拒否し、理由は「契約が必要」です。停止中の拒否とは別の理由として画面で区別します。Owner は請求情報にアクセスして初回の決済を開始でき、データエクスポートも使えます。運営者が作ったテナントも契約はなく、Owner が初回の決済を開始すると、申込みの確認と同じ初回支払い待ち（awaiting_first_payment）の契約が作られます。停止中と終了後は Owner だけが請求情報とデータエクスポートにアクセスでき、その他の利用は拒否します。ユーザー数が上限に達すると追加・招待だけを拒否し、既存ユーザーは利用できます。月間 AI 下書き数が上限に達すると次回更新日まで AI 下書きだけを停止します。件数は契約期間単位で数えます。
- 契約終了後 90 日間は Owner がテナントデータを全件エクスポートできます。終了からちょうど 90 日後に削除期限となり、期限に達したテナントの全データを削除します。削除失敗があっても他のテナントの処理を続け、失敗を報告します。
- SsoConfiguration: テナントごとの OpenID Connect 設定。クライアント秘密は暗号化値を保持し、表示しません。
- UserSsoIdentity: 利用者と issuer・subject の紐付け。
- SsoSignInAttempt: state、nonce、PKCE 検証値を持つ期限付き一回限りの SSO 試行。
- User: ログインする利用者。SuperAdmin は Tenant に属さないため tenantId が空です。
- UserInvitation: Owner またはユーザーを招待する権限を持つユーザーが発行する、期限付きのアカウント発行の招待です。
- Role: 権限範囲の束。SuperAdmin と Owner は fixed が真で、削除できません。
- PermissionScope: 業務上のまとまった権限範囲（改修依頼の受付、整理結果の確認と確定、見積の管理、資料の管理、顧客と導入システムの管理、組織の管理、ユーザーとロールの管理、テナント設定の管理）。code は固定の識別子です。
- UserRole: ユーザーへのロールの割り当て 1 件。
- RolePermissionScope: ロールへの権限範囲の割り当て 1 件。
- RoleCustomer: ロールが扱える顧客の限定 1 件。Owner は全顧客を扱うため、この関係を持ちません。
- Organization: テナントの組織（部署）。利用者の所属と閲覧の対象になります。code は取り込みファイルの照合に使う固定の識別子です。
- UserOrganization: 利用者の所属組織。isPrimary は主所属を示します。
- SignUpApplication: 訪問者が自分で申し込んだ 1 件。組織名、氏名、メールアドレス、パスワードのハッシュ、同意の記録、確認用の token のハッシュと期限を持ちます。token の値そのものは保存しません。確認が済むまでテナントも利用者も作りません。
- UserConsent: 利用者が同意した 1 文書 1 件。documentKind（利用規約かプライバシーポリシー）、documentVersion（同意した版）、consentedAt（同意した日時、UTC）を持ちます。申込みの確認で利用者を作るときに作ります。
- UserViewableOrganization: 利用者が閲覧できる組織。所属（UserOrganization）とは別に設定します。
- FileImport: ユーザーまたは組織の一覧ファイルを取り込んだ 1 回分。kind が対象（User か Organization）を示し、結果の status と、取り込んだファイルの sha256 を持ちます。
- Customer: テナントが保守を受け持つ相手の顧客。
- CustomerSystem: 顧客に導入したシステムと版。product は製品名、version は版です。空の version は未確認を示します。
- DocumentCustomerSystem: 資料を、資料を紐づけた顧客の導入システムに結びつける 1 件。公開制度資料は紐づけなしでもよいものとします。
- Document: 仕様書、過去の改修記録、公開制度資料の 1 件。sourceUrl は公開一次資料の URL か、Example Co., Ltd.の製品記録の所在で、不明なら空です。sha256 は取り込んだ内容のハッシュで、テナント内の重複判定に使います。ingestStatus は取り込みの状態（成功か失敗）です。
- DocumentSection: 資料内の根拠として指せる箇所。location は見出しやページなどの所在、body は本文です。
- ChangeRequest: 顧客からの改修依頼 1 件。receivedOn は受付日で、customerSystem と assigned のユーザーは未設定でもよいものとします。
- ChangeRequestItem: 依頼の要件、影響範囲、テスト観点、見積のいずれか 1 項目。reviewStatus は未確認、修正済み、確定の状態を持ちます。effortDays が空なら工数は未入力です。
- ChangeRequestItemDocumentSection: 依頼の項目が根拠とする資料の箇所 1 件。根拠がない項目は、この関係を持ちません。
- ChangeRequestHistory: 依頼に対する操作の記録 1 件（操作者、操作、発生時刻）。
- UserNotification: 利用者のヘッダーに出す通知 1 件。readAt が空なら未読です。
- TwoFactorCredential: 利用者の二要素認証の設定 1 件（利用者につき 0 か 1 件）。enabledAt が空なら確認前の設定、値があれば有効です。秘密鍵は暗号化して保存し、平文は保存しません。lastUsedTimeStep は最後に受け付けた時刻ステップで、同じ時刻ステップのコードは二度と受け付けません。failedAttemptCount と lockedUntil は誤ったコードの回数と一時的な停止の期限です。
- TwoFactorRecoveryCode: 二要素認証のリカバリーコード 1 件。利用者ごとに 10 件を発行し、コードのハッシュだけを保存します。usedAt が空なら未使用で、使うと 1 回限りで値が入ります。
- TwoFactorLoginChallenge: パスワードの確認後、二要素認証の確認の前に発行する一時的な確認 1 件。有効期限は 5 分で、確認が成功すると consumedAt に値が入り、再利用できません。トークンはハッシュだけを保存します。
- AuditLog: テナント内の操作の記録 1 件。誰が（actorUserId）、どの種類の操作を（operation）、どの対象に（objectType と objectId）、いつ（occurredAt、UTC）行い、成功したか（outcome）を記録します。追記だけで、更新と削除はしません。パスワード、トークン、確認コード、秘密鍵は含めません。テナントに属さない操作（SuperAdmin の操作や、存在しない利用者のログイン失敗）は tenantId が空です。

## 状態の意味

- ChangeRequest.status: 受付、下書き作成中、下書き作成失敗、整理中、確定の順。下書き作成が失敗した依頼は一覧に「作成失敗」と表示し、再実行できます。
- ChangeRequestItem.reviewStatus: 未確認（AI の下書きのまま）、修正済み（技術者が直した）、確定（技術者が確定した）。全項目が確定した後に出力します。
- Document.ingestStatus: 成功、失敗。失敗の資料は根拠に使いません。
- FileImport.status: 成功、失敗。
- TwoFactorCredential: 確認前（enabledAt が空）と有効（enabledAt に値あり）。有効な設定は、パスワードの確認の後に二要素認証の確認を要求します。
- AuditLog.outcome: 成功、失敗。ログインの失敗は、パスワードが違う場合、存在しない利用者の場合、利用が止まっている利用者の場合、確認コードが違う場合を記録します。

## 二要素認証と監査ログの規則

- 二要素認証は時刻ベースのワンタイムパスワード（RFC 6238、SHA-1、6 桁、30 秒）で、前後 1 時刻ステップのずれを受け付けます。
- 確認コードは、登録の確認、無効化、ログインの二つ目の確認のどれでも、受け付けた時刻ステップを記録し、同じ時刻ステップを再び受け付けません。
- 誤ったコードの回数が 5 回に達すると、その設定は 15 分間コードを受け付けません。
- 二つ目の確認が済むまでセッションは発行されません。二要素認証を有効にしていない利用者のログインは従来どおりです。
- 監査ログを読めるのは Owner だけで、読めるのは自分のテナントの記録だけです。期間は開始を含み終了を含まない UTC で指定し、利用者と操作で絞り、件数で区切って表示します。
- 回復コードで二要素認証を無効化でき、使ったコードは消費します。誤った回復コードは同じロック回数に数えます。
- SSO は issuer を https に限定し、PKCE S256、state、nonce、期限付き一回限りの試行を使います。初回は同じテナントの有効な利用者だけを検証済みメールアドレスで結び、以後は issuer と subject で結びます。有効な二要素認証があれば二つ目の確認を要求します。
- SSO の監査操作は `sso.configure` と `sso.sign_in` です。
- 監査ログの操作の種類（AuditOperation）は、データを変える操作と、ログインの成否です。操作の一覧は `AUDIT_OPERATIONS` が決めます。
- SignUpApplication.status: 確認待ち（pending）、確認済み（confirmed）。確認済みの申込みは、同じ token では再び確認できません（使用済み）。token は発行から 24 時間で期限切れとなり、期限後も確認待ちのまま残るため、確認メールを再送して新しい token で確認できます。再送するたびに古い token は使えなくなります。
- SignUpApplication.status: 確認待ち（pending）、確認済み（confirmed）。確認済みの申込みは、同じ token では再び確認できません（使用済み）。申込みの status を先に確認することは保証ではなく、`complete` の pending から confirmed への原子的な条件付き遷移が保証です。`complete` はこの呼び出しで遷移できたときだけ `completed` を返し、同時実行された 2 回目の確認には `already_confirmed` を返すため、確認結果は `already_used` になります。確認が済んだときは、テナント、Owner、同意の記録と、プラン small で初回支払い待ち（`awaiting_first_payment`）の Subscription を、この `complete` の同じ原子的な処理で保存します。Subscription だけが保存されたり、Subscription のないテナントが申込みの確認から作られたりすることはありません。token は発行から 24 時間で期限切れとなり、期限後も確認待ちのまま残るため、確認メールを再送して新しい token で確認できます。申込みの再申請や再送は、`replaceToken` と `savePending` の契約として以前の token を無効にし、以前の token では確認できなくなります。

申込みと再送の応答は、登録済みメールアドレスの有無を開示しません。入力検証と同意確認の後、申込みは未登録・登録済みのどちらでも、パスワードのハッシュ化、確認 token の生成、ユーザー検索、確認待ち申込みの保存、メール outbox への enqueue を同じ順序と回数で行います。登録済みの場合も確認待ち申込みを保存しますが、outbox の message kind は `alreadyRegistered` です。再送は、登録済み・未登録、確認待ちの有無にかかわらず、ユーザー検索、確認待ち申込み検索、token 生成、token の置換、outbox への enqueue を同じ順序と回数で行います。`replaceToken` は全ケースで 1 回の write とし、メールアドレスに対応する確認待ちレコードがあれば token hash と有効期限を更新し、なければ 0 行に影響します。登録済みは `alreadyRegistered`、未登録で確認待ちがあれば `confirmation`、それ以外は `none` です。

メール送信はドメインから outbox への定数時間・非ブロッキングの handover です。adapter は kind にかかわらず enqueue 1 回につき queue message を 1 件だけ永続キューへ書き込みます。`confirmation` の平文 token は一時的な queue message にだけ存在し、送信後に削除します。申込みテーブルには token のハッシュだけを保存し、平文 token は保存しません。`none` は queue message を受け取った後の送信処理でスキップします。

## 命名の確認

- 中間モデルは両端の名前を連結しました（UserRole、RolePermissionScope、RoleCustomer、UserOrganization、UserViewableOrganization、DocumentCustomerSystem、ChangeRequestItemDocumentSection）。
- 製品の一部の領域だけに属する entity は、その領域の名前を接頭辞にします。二要素認証の entity は TwoFactor、課金の entity は Subscription を接頭辞にします（Subscription、SubscriptionPlan、SubscriptionPlanDisplay など）。テナントや利用者のように製品全体で使う entity には付けません。
- 実装の手段を表す語（AI など）は名前に含めていません。
- 資料は、仕様書、過去の改修記録、公開制度資料の kind で区別します。
- 二要素認証の entity は、この領域の名前 TwoFactor を接頭辞にしました（TwoFactorCredential、TwoFactorRecoveryCode、TwoFactorLoginChallenge）。監査ログ（AuditLog）は製品全体で使うため接頭辞を付けていません。

## 未確定の事項

- 自己申込みの利用規約とプライバシーポリシーの版（LegalDocumentVersions）の値は、文面を確定する作業で決め、設定として渡します。ドメインは値を持ちません。確認時点で同意した版が現在の版と違えば、確認は失敗し、申込みし直します。
- 組織の閲覧の範囲は、ユーザーごとに設定します（ロールには持たせません）。ロールに持たせる必要が出た場合は別のエンティティとして追加します。
- 見積の金額は扱いません。工数（effortDays）だけを扱います。
## Unit B

顧客システム、資料、資料の引用箇所、改修依頼、依頼項目、履歴はすべて `tenant_id` でテナントに属します。顧客システムには移行時に顧客のテナントを設定します。資料は SHA-256 をテナント単位で一意にし、`succeeded` / `failed` の取り込み状態を持ちます。改修依頼は `received`、`drafting`、`draft_failed`、`reviewing`、`confirmed` を持ち、項目は `unreviewed`、`modified`、`confirmed` で確認します。

顧客制限は、対象権限を与えるロールの顧客集合の union です。対象ロールに顧客行がなければ、その権限範囲では無制限です。共有資料はテナント全体に見え、顧客に紐付く資料は許可された顧客が一つでもあれば見えます。

資料変換は Workers AI ではなく Worker 内の変換処理で行います。Markdown、テキスト、CSV、HTML は本文を分割し、PDF はページ単位で扱います。分割した `DocumentSection` は FTS5 trigram 検索に登録され、AI は検索結果だけを受け取ります。

## Web 画面

| 画面               | 主な操作                                                 | API                                                        |
| ------------------ | -------------------------------------------------------- | ---------------------------------------------------------- |
| 顧客一覧・編集     | 顧客と導入システムの作成・編集                           | `/api/customers`、`/api/customers/{id}/systems`            |
| 資料一覧・詳細     | 資料の取り込み、対象システムの再関連付け、引用箇所の閲覧 | `/api/documents`、`/api/documents/{id}/customer-systems`   |
| 改修依頼一覧・詳細 | 受付、担当者設定、項目編集・確定、再実行、Markdown 出力  | `/api/change-requests`、`/api/change-requests/{id}/output` |

各画面は Container と Presentational component を分離します。詳細画面は下書き作成中に再読み込みし、出力は全項目の確定後だけ有効です。
