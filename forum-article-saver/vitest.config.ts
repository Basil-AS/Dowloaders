import { defineConfig } from 'vitest/config';
// Timestamp fixtures assert local-time output against a fixed test timezone.
process.env.TZ = 'UTC';

export default defineConfig({
  test: { environment: 'happy-dom', globals: true, include: ['src/**/*.test.ts'] },
});
