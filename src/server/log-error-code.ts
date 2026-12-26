/**
 * Server log for a request that failed: the error code (such as P2028) or its class name.
 * Never the message, which can quote query values or connection details.
 */
export function logErrorCode(source: string, error: unknown) {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  const label = [code, name].find((value) => typeof value === 'string' && /^\w{2,60}$/.test(value));
  console.error(`[${source}] ${label ?? 'unknown error'}`);
}
