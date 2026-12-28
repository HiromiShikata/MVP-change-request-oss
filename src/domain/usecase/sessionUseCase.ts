import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  DAY_MILLISECONDS,
  sha256Hex,
  timeAfter,
  tokenGenerate,
} from "../entity/token";
import { userEmailNormalize } from "../entity/user";
import { hashPassword, verifyPassword } from "../password";
import type { Dependencies } from "./dependencies";

export const SESSION_LIFETIME_MILLISECONDS = 7 * DAY_MILLISECONDS;

const LOGIN_FAILED = "メールアドレスかパスワードが違います";

let absentUserPasswordHash: Promise<string> | null = null;

export type SessionIssued = { actor: Actor; token: string };

export async function sessionIssue(
  dependencies: Dependencies,
  userId: string,
): Promise<SessionIssued> {
  const actor = await dependencies.sessions.findActorByUserId(userId);
  if (!actor) {
    throw new DomainError("unauthenticated", LOGIN_FAILED);
  }
  const token = tokenGenerate();
  const now = dependencies.now();
  await dependencies.sessions.create(
    await sha256Hex(token),
    userId,
    timeAfter(now, SESSION_LIFETIME_MILLISECONDS),
    now.toISOString(),
  );
  return { actor, token };
}

export async function sessionCreate(
  dependencies: Dependencies,
  email: string,
  password: string,
): Promise<SessionIssued> {
  const user = await dependencies.users.findByEmail(userEmailNormalize(email));
  absentUserPasswordHash ??= hashPassword(tokenGenerate());
  const matched = await verifyPassword(
    password,
    user?.passwordHash ?? (await absentUserPasswordHash),
  );
  if (!user || !matched || user.status !== "active") {
    throw new DomainError("unauthenticated", LOGIN_FAILED);
  }
  return sessionIssue(dependencies, user.id);
}

export async function sessionFind(
  dependencies: Dependencies,
  token: string | null,
): Promise<Actor> {
  const actor = token
    ? await dependencies.sessions.findActor(
        await sha256Hex(token),
        dependencies.now().toISOString(),
      )
    : null;
  if (!actor) {
    throw new DomainError("unauthenticated", "ログインが必要です");
  }
  return actor;
}

export async function sessionDelete(
  dependencies: Dependencies,
  token: string,
): Promise<void> {
  await dependencies.sessions.delete(await sha256Hex(token));
}
