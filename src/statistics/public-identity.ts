import { z } from "zod";
const uuid = z.uuid().transform((v) => v.toLowerCase());
const text = z.string().max(120);
/** Confirmed profile identity (name/nickname) published after a game. */
export const publicPlayerIdentitySchema = z
  .object({
    personId: uuid,
    name: text.min(1),
    nickname: text.nullable(),
    confirmedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type PublicPlayerIdentity = z.infer<typeof publicPlayerIdentitySchema>;
export const publicPlayerIdentitiesSchema = z
  .array(publicPlayerIdentitySchema)
  .max(10000)
  .superRefine((items, ctx) => {
    if (new Set(items.map((i) => i.personId)).size !== items.length)
      ctx.addIssue({ code: "custom", message: "Identidade repetida." });
  });

type IdentityFact = {
  gameId: string;
  publishedAt: string;
  person: { id: string; name: string; nickname: string | null };
};

/**
 * Game publications keep the name/nickname frozen when each game was published.
 * The most recent public statement wins: the latest published game or a profile
 * confirmed after it. Snapshots are never rewritten; only presentation changes.
 */
export function applyCurrentPublicIdentities<T extends IdentityFact>(
  facts: T[],
  identities: readonly PublicPlayerIdentity[] = [],
): T[] {
  const latest = new Map<string, T>();
  for (const fact of facts) {
    const current = latest.get(fact.person.id);
    if (
      !current ||
      Date.parse(fact.publishedAt) > Date.parse(current.publishedAt) ||
      (Date.parse(fact.publishedAt) === Date.parse(current.publishedAt) &&
        fact.gameId > current.gameId)
    )
      latest.set(fact.person.id, fact);
  }
  const names = new Map<string, { name: string; nickname: string | null }>();
  for (const [id, fact] of latest)
    names.set(id, { name: fact.person.name, nickname: fact.person.nickname });
  for (const identity of identities) {
    const fact = latest.get(identity.personId);
    if (fact && Date.parse(identity.confirmedAt) > Date.parse(fact.publishedAt))
      names.set(identity.personId, {
        name: identity.name,
        nickname: identity.nickname,
      });
  }
  for (const fact of facts)
    fact.person = { ...fact.person, ...names.get(fact.person.id)! };
  return facts;
}
