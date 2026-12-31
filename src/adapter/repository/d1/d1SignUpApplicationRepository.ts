import { OWNER_ROLE_NAME } from "../../../domain/entity/role";
import type {
  SignUpApplication,
  SignUpApplicationConsent,
  SignUpApplicationStatus,
} from "../../../domain/entity/signUpApplication";
import type {
  SignUpApplicationCompletion,
  SignUpApplicationCompletionResult,
  SignUpApplicationRepository,
} from "../../../domain/usecase/adapter-interface/repository/signUpApplicationRepository";

type SignUpApplicationRow = {
  id: string;
  organization_name: string;
  owner_name: string;
  email: string;
  password_hash: string;
  status: SignUpApplicationStatus;
  token_hash: string;
  token_expires_at: string;
  created_at: string;
  confirmed_at: string | null;
};

type SignUpApplicationConsentRow = {
  document_kind: SignUpApplicationConsent["documentKind"];
  document_version: string;
  consented_at: string;
};

function toSignUpApplication(
  row: SignUpApplicationRow,
  consents: SignUpApplicationConsent[],
): SignUpApplication {
  return {
    id: row.id,
    organizationName: row.organization_name,
    ownerName: row.owner_name,
    email: row.email,
    passwordHash: row.password_hash,
    consents,
    status: row.status,
    tokenHash: row.token_hash,
    tokenExpiresAt: row.token_expires_at,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
  };
}

export class D1SignUpApplicationRepository
  implements SignUpApplicationRepository
{
  constructor(private readonly database: D1Database) {}

  async savePending(application: SignUpApplication): Promise<void> {
    const invalidatePendingConsents = this.database
      .prepare(
        "DELETE FROM sign_up_application_consents WHERE application_id IN (SELECT id FROM sign_up_applications WHERE email = ? AND status = 'pending')",
      )
      .bind(application.email);
    const invalidatePending = this.database
      .prepare(
        "DELETE FROM sign_up_applications WHERE email = ? AND status = 'pending'",
      )
      .bind(application.email);
    const insertApplication = this.database
      .prepare(
        "INSERT INTO sign_up_applications (id, organization_name, owner_name, email, password_hash, status, token_hash, token_expires_at, created_at, confirmed_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, NULL)",
      )
      .bind(
        application.id,
        application.organizationName,
        application.ownerName,
        application.email,
        application.passwordHash,
        application.tokenHash,
        application.tokenExpiresAt,
        application.createdAt,
      );
    const insertConsents = application.consents.map((consent) =>
      this.database
        .prepare(
          "INSERT INTO sign_up_application_consents (application_id, document_kind, document_version, consented_at) VALUES (?, ?, ?, ?)",
        )
        .bind(
          application.id,
          consent.documentKind,
          consent.documentVersion,
          consent.consentedAt,
        ),
    );
    await this.database.batch([
      invalidatePendingConsents,
      invalidatePending,
      insertApplication,
      ...insertConsents,
    ]);
  }

  async findPendingByEmail(email: string): Promise<SignUpApplication | null> {
    const row = await this.database
      .prepare(
        "SELECT * FROM sign_up_applications WHERE email = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      )
      .bind(email)
      .first<SignUpApplicationRow>();
    return row ? this.withConsents(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<SignUpApplication | null> {
    const row = await this.database
      .prepare("SELECT * FROM sign_up_applications WHERE token_hash = ?")
      .bind(tokenHash)
      .first<SignUpApplicationRow>();
    return row ? this.withConsents(row) : null;
  }

  async replaceToken(
    email: string,
    tokenHash: string,
    tokenExpiresAt: string,
  ): Promise<void> {
    await this.database
      .prepare(
        "UPDATE sign_up_applications SET token_hash = ?, token_expires_at = ? WHERE email = ? AND status = 'pending'",
      )
      .bind(tokenHash, tokenExpiresAt, email)
      .run();
  }

  async complete(
    completion: SignUpApplicationCompletion,
  ): Promise<SignUpApplicationCompletionResult> {
    const { tenant, applicationId } = completion;
    const pendingCondition =
      "EXISTS (SELECT 1 FROM sign_up_applications WHERE id = ? AND status = 'pending')";
    const statements = [
      this.database
        .prepare(
          `INSERT INTO tenants (id, name, status, created_at) SELECT ?, ?, 'active', ? WHERE ${pendingCondition}`,
        )
        .bind(
          tenant.tenantId,
          tenant.tenantName,
          tenant.createdAt,
          applicationId,
        ),
      this.database
        .prepare(
          `INSERT INTO roles (id, tenant_id, name, fixed, created_at) SELECT ?, ?, ?, 1, ? WHERE ${pendingCondition}`,
        )
        .bind(
          tenant.ownerRoleId,
          tenant.tenantId,
          OWNER_ROLE_NAME,
          tenant.createdAt,
          applicationId,
        ),
      this.database
        .prepare(
          `INSERT INTO users (id, tenant_id, email, name, password_hash, status, is_super_admin, created_at) SELECT ?, ?, ?, ?, ?, 'active', 0, ? WHERE ${pendingCondition}`,
        )
        .bind(
          tenant.ownerUserId,
          tenant.tenantId,
          tenant.ownerEmail,
          tenant.ownerName,
          completion.ownerPasswordHash,
          tenant.createdAt,
          applicationId,
        ),
      this.database
        .prepare(
          `INSERT INTO user_roles (id, user_id, role_id, assigned_at) SELECT ?, ?, ?, ? WHERE ${pendingCondition}`,
        )
        .bind(
          crypto.randomUUID(),
          tenant.ownerUserId,
          tenant.ownerRoleId,
          tenant.createdAt,
          applicationId,
        ),
      ...completion.consents.map((consent) =>
        this.database
          .prepare(
            `INSERT INTO user_consents (id, user_id, document_kind, document_version, consented_at) SELECT ?, ?, ?, ?, ? WHERE ${pendingCondition}`,
          )
          .bind(
            consent.id,
            consent.userId,
            consent.documentKind,
            consent.documentVersion,
            consent.consentedAt,
            applicationId,
          ),
      ),
      this.database
        .prepare(
          `INSERT INTO subscriptions (tenant_id, plan_code, status, current_period_start_at, current_period_end_at, contract_ended_at, data_deleted_at, notification_ids_at_last_occurred_at, last_notification_occurred_at, version) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${pendingCondition}`,
        )
        .bind(
          completion.subscription.tenantId,
          completion.subscription.planCode,
          completion.subscription.status,
          completion.subscription.currentPeriodStartAt,
          completion.subscription.currentPeriodEndAt,
          completion.subscription.contractEndedAt,
          completion.subscription.dataDeletedAt,
          JSON.stringify(
            completion.subscription.notificationIdsAtLastOccurredAt,
          ),
          completion.subscription.lastNotificationOccurredAt,
          completion.subscription.version,
          applicationId,
        ),
      this.database
        .prepare(
          "UPDATE sign_up_applications SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'pending'",
        )
        .bind(completion.confirmedAt, applicationId),
    ];
    const results = await this.database.batch(statements);
    const transition = results[results.length - 1];
    if (!transition) {
      throw new Error("Sign-up completion batch returned no transition result");
    }
    return transition.meta.changes === 1 ? "completed" : "already_confirmed";
  }

  private async withConsents(
    row: SignUpApplicationRow,
  ): Promise<SignUpApplication> {
    const rows = await this.database
      .prepare(
        "SELECT document_kind, document_version, consented_at FROM sign_up_application_consents WHERE application_id = ? ORDER BY rowid ASC",
      )
      .bind(row.id)
      .all<SignUpApplicationConsentRow>();
    return toSignUpApplication(
      row,
      rows.results.map((consent) => ({
        documentKind: consent.document_kind,
        documentVersion: consent.document_version,
        consentedAt: consent.consented_at,
      })),
    );
  }
}
