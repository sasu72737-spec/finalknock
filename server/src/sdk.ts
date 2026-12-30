// Local replacement for the original hosted action runtime.
//
// `defineAction({ description, request, response, handler })` just records
// the definition; server/src/index.ts validates each request with the zod
// schema, calls handler(ctx, args), and validates the response. The action
// logic in actions.ts is unchanged from the hosted version, apart from
// the MySQL adaptations noted at the top of that file.

import { z } from "zod";
import type { MySql2Database } from "drizzle-orm/mysql2";

export { z };

export interface Ctx {
  /** Drizzle database handle (MySQL, via a small mysql2 pool). */
  db<TSchema extends Record<string, unknown> = Record<string, never>>(): MySql2Database<TSchema>;
  /** Uploaded-file storage, backed by the local data/blobs folder. */
  blobs: {
    put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<void>;
    getUrl(key: string): Promise<string>;
    delete(key: string): Promise<void>;
  };
  /**
   * Standalone/local deployment: whoever runs this server is the site
   * owner, so the one-time first-admin setup is allowed. Setup still only
   * works while no admin account exists.
   */
  viewer: { isOwner: boolean };
  /** Client queries refetch on their own; nothing to invalidate server-side. */
  invalidateQueries(): void;
}

export interface ActionDef<ReqSchema extends z.ZodType = z.ZodType, ResSchema extends z.ZodType = z.ZodType> {
  description?: string;
  request: ReqSchema;
  response: ResSchema;
  handler: (ctx: Ctx, args: z.output<ReqSchema>) => Promise<z.output<ResSchema>>;
}

export type ActionsModule = Record<string, ActionDef>;

export function defineAction<ReqSchema extends z.ZodType, ResSchema extends z.ZodType>(
  def: ActionDef<ReqSchema, ResSchema>,
): ActionDef<ReqSchema, ResSchema> {
  return def;
}
