import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  turbopack: { root: process.cwd() },
  // TASK-313: inlined at build time for client menus and server guards alike;
  // `next build` and `next start` must use the same PROJECT_SCOPE.
  env: { PROJECT_SCOPE: process.env.PROJECT_SCOPE ?? '' },
};

export default nextConfig;
