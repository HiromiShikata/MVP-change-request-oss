import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";

export async function profileUpdate(
  dependencies: Dependencies,
  actor: Actor,
  name: string,
): Promise<Actor> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new DomainError("invalid", "氏名を入力してください");
  }
  await dependencies.users.updateName(actor.id, trimmed);
  return { ...actor, name: trimmed };
}
