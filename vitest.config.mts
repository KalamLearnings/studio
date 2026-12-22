// Vitest reads no tsconfig paths, so the `@/` alias the app uses is named
// here. Tests of other checkouts under `.worktrees/` are not this tree's.
import { fileURLToPath } from 'node:url';

const config = {
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '') } },
  test: { exclude: ['**/node_modules/**', '**/.next/**', '.worktrees/**'] },
};

export default config;
