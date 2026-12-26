import { defineConfig } from 'vitest/config';

// Unit, security and integrity tests (plain Node). End-to-end tests against the
// packaged binary live in tests/e2e and run with `npm run test:e2e`.
export default defineConfig({
  test: {
    include: ['tests/security/**/*.test.mjs', 'tests/integrity/**/*.test.mjs', 'tests/providers/**/*.test.mjs', 'tests/features/**/*.test.mjs', 'tests/proactive/**/*.test.mjs', 'tests/search/**/*.test.mjs', 'tests/skills/**/*.test.mjs', 'tests/projects/**/*.test.mjs', 'tests/imports/**/*.test.mjs', 'tests/api/**/*.test.mjs', 'tests/research/**/*.test.mjs', 'tests/agents/**/*.test.mjs', 'tests/files/**/*.test.mjs'],
    globalSetup: ['tests/clean.mjs'],
    testTimeout: 30_000,
    // The trials of a model would add calls to the ones that are counted; they have their own tests.
    env: { OPENLAB_PROBES: 'off' },
  },
});
