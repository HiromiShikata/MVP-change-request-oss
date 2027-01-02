import { createHash } from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { type Actor, actorRequirePermission } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import { sectionTextSplit } from "../entity/sectionText";
import {
  LONG_TEXT_MAX_LENGTH,
  ONE_LINE_TEXT_MAX_LENGTH,
  requireTextWithinLimit,
} from "../entity/textLimit";
import type { DocumentKind } from "./adapter-interface/draftingModel";
import type { DocumentRepository } from "./adapter-interface/repository/documentRepository";
import type { Dependencies } from "./dependencies";

const repository = (dependencies: Dependencies): DocumentRepository =>
  dependencies.documents;
const DOCUMENT_KINDS: readonly DocumentKind[] = [
  "specification",
  "change_record",
  "public_notice",
];
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return new TextDecoder("utf-8").decode(bytes.slice(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.slice(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.slice(2));
  const prefix = new TextDecoder("ascii").decode(bytes.slice(0, 1000));
  const charset = prefix.match(/<meta[^>]+charset=["']?([^\s"'>]+)/i)?.[1];
  return new TextDecoder(charset ?? "utf-8", { fatal: false }).decode(bytes);
}
function splitText(text: string): Array<{ location: string; body: string }> {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sections: Array<{ location: string; body: string }> = [];
  const path: string[] = [];
  let body: string[] = [];
  let fence: { marker: string; length: number } | null = null;
  const flush = () => {
    const value = body.join("\n").trim();
    if (value)
      for (const sectionBody of sectionTextSplit(value, 2000))
        sections.push({
          location: path.join(" / ") || "本文",
          body: sectionBody,
        });
    body = [];
  };
  for (const line of lines) {
    const fenceLine = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
    if (fenceLine) {
      const marker = fenceLine[1] ?? "";
      if (!fence) fence = { marker: marker.charAt(0), length: marker.length };
      else if (
        marker[0] === fence.marker &&
        marker.length >= fence.length &&
        !(fenceLine[2] ?? "").trim()
      )
        fence = null;
      body.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!heading || fence) {
      body.push(line);
      continue;
    }
    flush();
    const level = heading[1]?.length ?? 1;
    path.splice(level - 1);
    path[level - 1] = heading[2] ?? "";
    path.splice(level);
  }
  flush();
  return sections;
}
async function convert(
  bytes: Uint8Array,
  fileName: string,
): Promise<Array<{ location: string; body: string }>> {
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  if (
    !["md", "markdown", "txt", "csv", "html", "htm", "pdf"].includes(
      extension,
    ) ||
    bytes.length === 0
  )
    throw new Error("unreadable");
  if (extension === "pdf") {
    const pdf = await getDocumentProxy(bytes);
    const extracted = await extractText(pdf);
    return extracted.text.flatMap((page, index) =>
      splitText(page).map((section) => ({
        ...section,
        location: `p.${index + 1}`,
      })),
    );
  }
  const text =
    extension === "html" || extension === "htm"
      ? htmlToText(decode(bytes))
      : decode(bytes);
  return splitText(text);
}

function htmlToText(html: string): string {
  let out = "";
  let position = 0;
  while (position < html.length) {
    const tagStart = html.indexOf("<", position);
    if (tagStart < 0) {
      out += html.slice(position);
      break;
    }
    out += html.slice(position, tagStart);
    const tagEnd = html.indexOf(">", tagStart + 1);
    if (tagEnd < 0) {
      out += html.slice(tagStart);
      break;
    }
    const tag = html.slice(tagStart + 1, tagEnd);
    const heading = /^h([1-6])(?:\s|\/|$)/i.exec(tag);
    const headingClose = /^\/h[1-6]\s*$/i.exec(tag);
    if (heading?.[1]) {
      out += `\n${"#".repeat(Number(heading[1]))} `;
    } else if (headingClose) {
      out += "\n";
    } else {
      out += " ";
    }
    position = tagEnd + 1;
  }
  return out;
}
export async function documentCreate(
  dependencies: Dependencies,
  actor: Actor,
  input: {
    bytes: Uint8Array;
    fileName: string;
    title: string;
    kind: DocumentKind;
    sourceUrl: string | null;
    customerSystemIds: string[];
  },
) {
  const tenant = actorRequirePermission(actor, "document_management");
  if (!DOCUMENT_KINDS.includes(input.kind))
    throw new DomainError("invalid", "資料の種類を指定してください");
  requireTextWithinLimit("資料の題名", input.title, ONE_LINE_TEXT_MAX_LENGTH);
  requireTextWithinLimit("出典 URL", input.sourceUrl, ONE_LINE_TEXT_MAX_LENGTH);
  const storageBytes = new Uint8Array(input.bytes);
  if (input.sourceUrl && !/^https?:\/\//i.test(input.sourceUrl))
    throw new DomainError("invalid", "出典 URL が不正です");
  if (storageBytes.byteLength > 10 * 1024 * 1024)
    throw new DomainError("invalid", "ファイルが大きすぎます");
  for (const systemId of input.customerSystemIds)
    if (
      !(await dependencies.customerSystems.customerAllowed(
        tenant.tenantId,
        actor.id,
        systemId,
        ["document_management"],
      ))
    )
      throw new DomainError("forbidden", "顧客の範囲外です");
  if (
    input.customerSystemIds.length === 0 &&
    !actor.isOwner &&
    !(await dependencies.customerSystems.unrestricted(
      tenant.tenantId,
      actor.id,
      ["document_management"],
    ))
  )
    throw new DomainError("forbidden", "顧客を指定してください");
  const sha256 = createHash("sha256").update(storageBytes).digest("hex");
  const existing = await repository(dependencies).findByHash(
    tenant.tenantId,
    sha256,
  );
  if (existing) {
    const visible = await repository(dependencies).get(
      tenant.tenantId,
      actor.id,
      existing.id,
    );
    const marked = visible ?? {};
    Object.defineProperty(marked, "duplicate", { value: true });
    return marked as typeof existing;
  }
  let ingestStatus: "succeeded" | "failed" = "succeeded";
  let ingestError: string | null = null;
  let sections: Array<{ location: string; body: string }> = [];
  try {
    sections = await convert(storageBytes, input.fileName);
    if (sections.length === 0) throw new Error("empty");
  } catch {
    ingestStatus = "failed";
    ingestError = "ファイルを読み込めません";
  }
  requireTextWithinLimit(
    "資料の本文",
    sections.map((section) => section.body).join(""),
    LONG_TEXT_MAX_LENGTH,
  );
  const id = crypto.randomUUID();
  await dependencies.files.put(
    `documents/${tenant.tenantId}/${id}`,
    input.bytes,
  );
  return repository(dependencies).create({
    id,
    tenantId: tenant.tenantId,
    title: input.title,
    kind: input.kind,
    sourceUrl: input.sourceUrl,
    sha256,
    ingestStatus,
    ingestError,
    fileName: input.fileName,
    createdAt: dependencies.now().toISOString(),
    sections: sections.map((section) => ({
      ...section,
      id: crypto.randomUUID(),
    })),
    customerSystemIds: input.customerSystemIds,
  });
}
export async function documentList(dependencies: Dependencies, actor: Actor) {
  const tenant = actorRequirePermission(actor, "document_management");
  return {
    items: await repository(dependencies).list(tenant.tenantId, actor.id),
  };
}
export async function documentGet(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
) {
  const tenant = actorRequirePermission(actor, "document_management");
  const result = await repository(dependencies).get(
    tenant.tenantId,
    actor.id,
    id,
  );
  if (!result) throw new DomainError("not_found", "資料が見つかりません");
  return result;
}
export async function documentSetStopped(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  stopped: boolean,
) {
  const tenant = actorRequirePermission(actor, "document_management");
  const result = await repository(dependencies).setStopped(
    tenant.tenantId,
    actor.id,
    id,
    stopped,
    dependencies.now().toISOString(),
  );
  if (!result) throw new DomainError("not_found", "資料が見つかりません");
  return result;
}
export async function documentRelink(
  dependencies: Dependencies,
  actor: Actor,
  id: string,
  customerSystemIds: string[],
) {
  const tenant = actorRequirePermission(actor, "document_management");
  for (const systemId of customerSystemIds)
    if (
      !(await dependencies.customerSystems.customerAllowed(
        tenant.tenantId,
        actor.id,
        systemId,
        ["document_management"],
      ))
    )
      throw new DomainError("forbidden", "顧客の範囲外です");
  if (!actor.isOwner && customerSystemIds.length === 0)
    throw new DomainError("forbidden", "顧客を指定してください");
  const result = await repository(dependencies).relink(
    tenant.tenantId,
    actor.id,
    id,
    customerSystemIds,
  );
  if (!result) throw new DomainError("not_found", "資料が見つかりません");
  return result;
}
