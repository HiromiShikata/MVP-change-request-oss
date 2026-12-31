import { AnthropicDraftingModel } from "../adapter/drafting/anthropicDraftingModel";
import {
  WORKERS_AI_DRAFTING_MODEL,
  type WorkersAiBinding,
  WorkersAiDraftingModel,
} from "../adapter/drafting/workersAiDraftingModel";
import {
  type AttemptLimiter,
  credentialAttemptRejection,
} from "../adapter/endpoint/rest/credentialAttemptLimit";
import {
  LEGAL_DOCUMENT_EFFECTIVE_DATE_PATH,
  legalDocumentEffectiveDateResponse,
} from "../adapter/endpoint/rest/legalDocumentEffectiveDate";
import { responseError, responseJson } from "../adapter/endpoint/rest/response";
import { routePatternOf, routeRequest } from "../adapter/endpoint/rest/router";
import {
  operatorMailSenderOf,
  reportUnhandledError,
} from "../adapter/error-report/reportUnhandledError";
import { AwsSesMailer } from "../adapter/mail/awsSesMailer";
import { ConsoleMailer } from "../adapter/mail/consoleMailer";
import { UnavailableMailer } from "../adapter/mail/unavailableMailer";
import { D1ChangeRequestRepository } from "../adapter/repository/d1/d1ChangeRequestRepository";
import { D1CustomerRepository } from "../adapter/repository/d1/d1CustomerRepository";
import { D1CustomerSystemRepository } from "../adapter/repository/d1/d1CustomerSystemRepository";
import { D1DocumentRepository } from "../adapter/repository/d1/d1DocumentRepository";
import { D1FileImportRepository } from "../adapter/repository/d1/d1FileImportRepository";
import { D1OperatorErrorNotificationRepository } from "../adapter/repository/d1/d1OperatorErrorNotificationRepository";
import { D1OrganizationRepository } from "../adapter/repository/d1/d1OrganizationRepository";
import { D1PasswordResetTokenRepository } from "../adapter/repository/d1/d1PasswordResetTokenRepository";
import { D1RoleRepository } from "../adapter/repository/d1/d1RoleRepository";
import { D1SessionRepository } from "../adapter/repository/d1/d1SessionRepository";
import { D1TenantRepository } from "../adapter/repository/d1/d1TenantRepository";
import { D1UserInvitationRepository } from "../adapter/repository/d1/d1UserInvitationRepository";
import { D1UserNotificationRepository } from "../adapter/repository/d1/d1UserNotificationRepository";
import { D1UserRepository } from "../adapter/repository/d1/d1UserRepository";
import { DomainError } from "../domain/entity/domainError";
import type { DraftingModel } from "../domain/usecase/adapter-interface/draftingModel";
import type { Mailer } from "../domain/usecase/adapter-interface/mailer";
import { changeRequestDraftRun } from "../domain/usecase/changeRequestUseCase";
import type { Dependencies } from "../domain/usecase/dependencies";

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  FILES: R2Bucket;
  ENVIRONMENT?: string;
  AWS_SES_REGION?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  MAIL_FROM?: string;
  DRAFT_QUEUE: Queue;
  CREDENTIAL_PAIR_RATE_LIMITER?: AttemptLimiter;
  CREDENTIAL_IP_RATE_LIMITER?: AttemptLimiter;
  CREDENTIAL_ATTEMPT_LIMIT?: string;
  AI?: WorkersAiBinding;
  DRAFTING_PROVIDER?: string;
  WORKERS_AI_DRAFTING_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  OPERATOR_EMAIL?: string;
  APP_ORIGIN?: string;
  LEGAL_DOCUMENTS_EFFECTIVE_DATE?: string;
}

const unboundAi: WorkersAiBinding = {
  run: async () => {
    throw new Error("Workers AI binding AI is not configured");
  },
};

export function draftingModelOf(env: Env): DraftingModel {
  if (env.DRAFTING_PROVIDER === "anthropic" && env.ANTHROPIC_API_KEY) {
    return new AnthropicDraftingModel(env.ANTHROPIC_API_KEY);
  }
  return new WorkersAiDraftingModel(
    env.AI ?? unboundAi,
    env.WORKERS_AI_DRAFTING_MODEL ?? WORKERS_AI_DRAFTING_MODEL,
  );
}

function mailerOf(env: Env): Mailer {
  if (
    env.AWS_SES_REGION &&
    env.AWS_ACCESS_KEY_ID &&
    env.AWS_SECRET_ACCESS_KEY &&
    env.MAIL_FROM
  ) {
    return new AwsSesMailer(
      env.AWS_SES_REGION,
      env.AWS_ACCESS_KEY_ID,
      env.AWS_SECRET_ACCESS_KEY,
      env.MAIL_FROM,
    );
  }
  return env.ENVIRONMENT === "local"
    ? new ConsoleMailer()
    : new UnavailableMailer();
}

export function dependenciesOf(env: Env, origin: string): Dependencies {
  return {
    users: new D1UserRepository(env.DB),
    sessions: new D1SessionRepository(env.DB),
    userInvitations: new D1UserInvitationRepository(env.DB),
    passwordResetTokens: new D1PasswordResetTokenRepository(env.DB),
    roles: new D1RoleRepository(env.DB),
    organizations: new D1OrganizationRepository(env.DB),
    fileImports: new D1FileImportRepository(env.DB),
    tenants: new D1TenantRepository(env.DB),
    userNotifications: new D1UserNotificationRepository(env.DB),
    customers: new D1CustomerRepository(env.DB),
    mailer: mailerOf(env),
    origin,
    now: () => new Date(),
    changeRequests: new D1ChangeRequestRepository(env.DB),
    customerSystems: new D1CustomerSystemRepository(env.DB),
    documents: new D1DocumentRepository(env.DB),
    files: env.FILES,
    draftingModel: draftingModelOf(env),
    draftQueue: env.DRAFT_QUEUE,
    operatorEmail: env.OPERATOR_EMAIL ?? null,
  };
}

async function sendOperatorErrorDigest(env: Env): Promise<void> {
  if (!env.OPERATOR_EMAIL) return;
  const repository = new D1OperatorErrorNotificationRepository(env.DB);
  const digests = await repository.listUnreported();
  const sender = operatorMailSenderOf(env);
  for (const digest of digests) {
    try {
      await sender.send(
        env.OPERATOR_EMAIL,
        `[改修依頼管理] 処理されなかったエラーの日次集計: ${digest.place}`,
        [
          `場所: ${digest.place}`,
          `エラーの種類: ${digest.errorName}`,
          `未報告の発生回数: ${digest.occurrences}`,
          `最初の発生時刻（UTC）: ${digest.firstOccurredAt}`,
          `最後の発生時刻（UTC）: ${digest.lastOccurredAt}`,
        ].join("\n"),
      );
      await repository.markReported(digest);
    } catch (error) {
      console.error(
        "operator error digest was not delivered",
        digest.fingerprint,
        error,
      );
    }
  }
}

export async function handleRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) {
    return env.ASSETS.fetch(request);
  }
  try {
    if (url.pathname === LEGAL_DOCUMENT_EFFECTIVE_DATE_PATH) {
      return legalDocumentEffectiveDateResponse(env);
    }
    const rejection = await credentialAttemptRejection(
      request,
      env.CREDENTIAL_ATTEMPT_LIMIT === "disabled"
        ? "disabled"
        : {
            pair: env.CREDENTIAL_PAIR_RATE_LIMITER,
            address: env.CREDENTIAL_IP_RATE_LIMITER,
          },
    );
    if (rejection) return rejection;
    return await routeRequest({
      request,
      url,
      dependencies: dependenciesOf(env, url.origin),
      secureCookie: env.ENVIRONMENT !== "local",
    });
  } catch (error) {
    if (error instanceof DomainError) {
      return responseError(error);
    }
    console.error(error);
    const reportId = await reportUnhandledError(
      env,
      `${request.method} ${routePatternOf(request.method, url.pathname)}`,
      error,
    );
    return responseJson(
      { error: "処理に失敗しました" },
      500,
      reportId === null ? {} : { "x-error-report-id": reportId },
    );
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      const body = message.body as {
        tenantId: string;
        changeRequestId: string;
      };
      try {
        await changeRequestDraftRun(
          dependenciesOf(env, env.APP_ORIGIN ?? ""),
          body,
        );
      } catch (error) {
        if (!(error instanceof DomainError)) {
          console.error(error);
          await reportUnhandledError(
            env,
            "queue mvp-change-request-drafts",
            error,
          );
        }
        throw error;
      }
    }
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    if (!env.OPERATOR_EMAIL) return;
    try {
      await sendOperatorErrorDigest(env);
    } catch (error) {
      console.error("operator error digest was not delivered", error);
    }
  },
} satisfies ExportedHandler<Env>;
