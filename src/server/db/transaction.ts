/**
 * Limits for interactive transactions that run many queries (TASK-319). Prisma's defaults
 * (wait 2 s, run 5 s) are too short when the database is far from the app server.
 */
export const TRANSACTION_LIMITS = { maxWait: 10000, timeout: 30000 } as const;
