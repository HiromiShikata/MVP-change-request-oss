// Live trial of the Workers AI drafting check, run with the product's own drafting code.
//
// Usage, from the repository root:
//   CLOUDFLARE_ACCOUNT_ID=<account id> \
//   CLOUDFLARE_API_TOKEN_FILE=<path of a file that holds only the API token> \
//   npx tsx --tsconfig tsconfig.worker.json src/test/trialWorkersAiDrafting.ts \
//     --runs 2 \
//     --document <reference document path>[:<kind>] \
//     <request file> [<request file> ...]
//
// A request file is JSON: {"title": string, "body": string, "systemLabel"?: string}.
// A reference document is registered with the product's documentCreate path, so its
// sections are found by the same section search the product uses. Kind is
// specification (default), change_record or public_notice.
//
// Environment:
//   CLOUDFLARE_ACCOUNT_ID        account that runs the model (required)
//   CLOUDFLARE_API_TOKEN_FILE    file that holds the API token (required); the token is never printed
//   NEURON_LIMIT                 stop before any model call once this many Neurons are used (default 9000)
//   NEURONS_ALREADY_USED         Neurons already used today, counted against NEURON_LIMIT (default 0)
//   WORKERS_AI_DRAFTING_MODEL    model name (default: the product's drafting model)
//
// Output: one JSON record per run on stdout, with the saved items and their citations,
// the dropped items with the reason, the model calls, the Neurons, and any model error.

import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  type DraftingDrop,
  WORKERS_AI_DRAFTING_MODEL,
  WorkersAiDraftingModel,
} from "../adapter/drafting/workersAiDraftingModel";
import type { DocumentKind } from "../domain/usecase/adapter-interface/draftingModel";
import { changeRequestDraftRun } from "../domain/usecase/changeRequestUseCase";
import { documentCreate } from "../domain/usecase/documentUseCase";
import { dependenciesOf } from "../worker/index";
import {
  assignRole,
  createTestHarness,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
} from "./harness";

type RequestFile = { title: string; body: string; systemLabel?: string };

type BindingState = {
  calls: number;
  neurons: number;
  stopped: boolean;
  lastError: string | null;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function parseArguments(argv: string[]): {
  runs: number;
  documents: { path: string; kind: DocumentKind }[];
  requestFiles: string[];
} {
  let runs = 1;
  const documents: { path: string; kind: DocumentKind }[] = [];
  const requestFiles: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? "";
    if (argument === "--runs") {
      runs = Number(argv[index + 1]);
      index += 1;
    } else if (argument === "--document") {
      const value = argv[index + 1] ?? "";
      index += 1;
      const separator = value.lastIndexOf(":");
      const kind = separator > 0 ? value.slice(separator + 1) : "specification";
      const path = separator > 0 ? value.slice(0, separator) : value;
      if (
        kind !== "specification" &&
        kind !== "change_record" &&
        kind !== "public_notice"
      )
        throw new Error(`unknown document kind for ${basename(path)}`);
      documents.push({ path, kind });
    } else {
      requestFiles.push(argument);
    }
  }
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error("--runs must be a positive integer");
  if (!requestFiles.length) throw new Error("give at least one request file");
  return { runs, documents, requestFiles };
}

async function main(): Promise<void> {
  const { runs, documents, requestFiles } = parseArguments(
    process.argv.slice(2),
  );
  const accountId = requiredEnv("CLOUDFLARE_ACCOUNT_ID");
  const token = (
    await readFile(requiredEnv("CLOUDFLARE_API_TOKEN_FILE"), "utf8")
  ).trim();
  const limit = Number(process.env.NEURON_LIMIT ?? "9000");
  let usedNeurons = Number(process.env.NEURONS_ALREADY_USED ?? "0");
  const modelName =
    process.env.WORKERS_AI_DRAFTING_MODEL ?? WORKERS_AI_DRAFTING_MODEL;

  const harness = await createTestHarness();
  const tenantId = "trial-tenant";
  await insertTenant(harness.env.DB, tenantId, "Trial tenant");
  await insertUser(harness.env.DB, {
    id: "trial-owner",
    tenantId,
    email: "owner@example.com",
    name: "Trial owner",
  });
  await insertRole(harness.env.DB, {
    id: "trial-owner-role",
    tenantId,
    name: "Trial owner",
    fixed: 1,
  });
  await assignRole(harness.env.DB, "trial-owner", "trial-owner-role");
  await grantScope(harness.env.DB, "trial-owner-role", "document_management");
  const base = dependenciesOf(
    {
      ...harness.env,
      DRAFT_QUEUE: {
        send: async () => undefined,
      } as unknown as typeof harness.env.DRAFT_QUEUE,
    },
    "http://localhost",
  );
  const customer = await base.changeRequests.customerCreate(
    tenantId,
    "Trial customer",
    "active",
  );
  const system = await base.changeRequests.systemCreate(
    tenantId,
    customer.id,
    "Trial system",
    null,
    null,
  );

  const actor = {
    id: "trial-owner",
    name: "Trial owner",
    email: "owner@example.com",
    tenantId,
    tenantName: "Trial tenant",
    isSuperAdmin: false,
    isOwner: true,
    permissions: [],
  };
  for (const document of documents) {
    const title = basename(document.path);
    await documentCreate(base, actor, {
      bytes: new TextEncoder().encode(await readFile(document.path, "utf8")),
      fileName: title,
      title,
      kind: document.kind,
      sourceUrl: null,
      customerSystemIds: [system.id],
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  for (const file of requestFiles) {
    const request = JSON.parse(await readFile(file, "utf8")) as RequestFile;
    for (let run = 1; run <= runs; run += 1) {
      const changeRequestId = `trial-${crypto.randomUUID()}`;
      await base.changeRequests.changeRequestCreate({
        id: changeRequestId,
        tenantId,
        customerSystemId: system.id,
        assignedUserId: null,
        title: request.title,
        body: request.body,
        receivedOn: today,
        status: "drafting",
        createdAt: new Date().toISOString(),
      });
      const state: BindingState = {
        calls: 0,
        neurons: 0,
        stopped: false,
        lastError: null,
      };
      const drops: DraftingDrop[] = [];
      const binding = {
        run: async (name: string, input: unknown): Promise<unknown> => {
          try {
            if (usedNeurons >= limit) {
              state.stopped = true;
              throw new Error(
                `Neurons limit reached (${usedNeurons}/${limit}); no further model call is made`,
              );
            }
            const response = await fetch(
              `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${encodeURIComponent(name)}`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${token}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify(input),
              },
            );
            if (!response.ok)
              throw new Error(`Workers AI HTTP ${response.status}`);
            const body = (await response.json()) as { result?: unknown };
            const usage = (
              body.result as { usage?: { neurons?: unknown } } | undefined
            )?.usage;
            const neurons =
              typeof usage?.neurons === "number" ? usage.neurons : 0;
            usedNeurons += neurons;
            state.neurons += neurons;
            state.calls += 1;
            return body.result;
          } catch (error) {
            state.lastError =
              error instanceof Error ? error.message : String(error);
            throw error;
          }
        },
      };
      const model = new WorkersAiDraftingModel(binding, modelName, (drop) =>
        drops.push(drop),
      );
      await changeRequestDraftRun(
        { ...base, draftingModel: model },
        { tenantId, changeRequestId },
      );
      const detail = await base.changeRequests.changeRequestGet(
        tenantId,
        "",
        changeRequestId,
      );
      const record = {
        file: basename(file),
        run,
        status: detail?.status ?? null,
        modelError: state.lastError,
        items: (detail?.items ?? []).map((item) => ({
          category: item.category,
          content: item.content,
          citations: item.sections.map((section) => ({
            document: section.documentTitle,
            location: section.location,
            quote: (section as { quote?: string }).quote ?? null,
          })),
        })),
        dropped: drops,
        calls: state.calls,
        neurons: state.neurons,
        stoppedBeforeCall: state.stopped,
        cumulativeNeurons: usedNeurons,
      };
      console.log(JSON.stringify(record, null, 2));
    }
  }
}

// The local Wrangler proxy keeps handles open after the runs, so the process exits explicitly.
main().then(
  () => process.exit(0),
  (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  },
);
