import type { Actor } from "../../../entity/actor";

export interface SessionRepository {
  create(
    tokenHash: string,
    userId: string,
    expiresAt: string,
    createdAt: string,
  ): Promise<void>;
  findActor(tokenHash: string, now: string): Promise<Actor | null>;
  findActorByUserId(userId: string): Promise<Actor | null>;
  delete(tokenHash: string): Promise<void>;
  deleteByUserId(userId: string): Promise<void>;
}
