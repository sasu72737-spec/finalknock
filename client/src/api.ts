// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. Each call POSTs `{ action, args }` to `/actions` on the same
// origin (Vite proxies it to the Express server in dev; in production the
// Express server serves both the site and /actions).
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime.

import type { Actions } from "../../server/src/actions";
import type { z } from "zod";

type RequestOf<T, K extends keyof T> = z.input<T[K]["request" & keyof T[K]]>;
type ResponseOf<T, K extends keyof T> = z.output<T[K]["response" & keyof T[K]]>;

/** e.g. ApiResponse<typeof api, "getHome"> — the resolved return type. */
export type ApiResponse<T, K extends keyof T> = T[K] extends (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ...args: any[]
) => Promise<infer R>
  ? R
  : never;
/** e.g. ApiRequest<typeof api, "login"> — the argument type. */
export type ApiRequest<T, K extends keyof T> = T[K] extends (args: infer A) => unknown
  ? A
  : never;

type ActionClient<T> = {
  [K in keyof T]: (args: RequestOf<T, K>) => Promise<ResponseOf<T, K>>;
};

function createActionClient<T>(): ActionClient<T> {
  return new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (typeof prop !== "string") return undefined;
        return async (args: unknown) => {
          let res: Response;
          try {
            res = await fetch("/actions", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: prop, args: args ?? {} }),
            });
          } catch {
            throw new Error("Could not reach the server. Is `npm run dev` still running?");
          }
          const data: unknown = await res.json().catch(() => null);
          if (!res.ok) {
            const message =
              data && typeof data === "object" && "error" in data && typeof data.error === "string"
                ? data.error
                : `Request failed (${res.status}). Please try again.`;
            throw new Error(message);
          }
          return data;
        };
      },
    },
  ) as ActionClient<T>;
}

export const api = createActionClient<typeof Actions>();
