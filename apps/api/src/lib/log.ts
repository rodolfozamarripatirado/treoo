interface SafeError { type: string; message: string; stack: string; [more: string]: unknown }

/**
 * What an error leaves in the server log: where it failed and why, never what people wrote. Database errors
 * carry the values of the query (answers, emails, password hashes) in their message, so those are left out.
 */
export function safeError(e: unknown, depth = 0): SafeError {
  if (!(e instanceof Error)) return { type: typeof e, message: '', stack: '' };
  const x = e as Error & { code?: unknown; query?: unknown; severity?: unknown; table?: unknown; constraint?: unknown; column?: unknown };
  const fromQuery = 'params' in x, fromDatabase = typeof x.severity === 'string';
  const message = fromQuery ? 'Failed query' : fromDatabase ? 'Database error' : x.message;
  return {
    type: x.name, message, code: x.code,
    ...(fromQuery ? { query: x.query } : {}),
    ...(fromDatabase ? { table: x.table, constraint: x.constraint, column: x.column } : {}),
    // The first lines of a stack repeat the message.
    stack: (x.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n'),
    ...(x.cause && depth < 3 ? { cause: safeError(x.cause, depth + 1) } : {}),
  };
}

/** Links that let somebody in carry their secret in the address. */
export const safeUrl = (url: string) => url.replace(/^\/(invite|join|guardian)\/[^/?#]+/, '/$1/…');
