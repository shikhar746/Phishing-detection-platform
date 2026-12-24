import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    setupFiles: ['test/setup.ts'],
    // the MongoDB tests may download a mongod binary on their first run
    hookTimeout: 180_000,
    environment: 'node',
    // Set before src/config/env.ts loads; dotenv never overrides variables that
    // already exist, so tests never read secrets from api/.env.
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-access-secret',
      REFRESH_SECRET: 'test-refresh-secret',
      ACCESS_TOKEN_TTL: '15m',
      REFRESH_TOKEN_TTL: '7d',
      MONGODB_URI: 'mongodb://127.0.0.1:1/set-per-test-file-by-test-setup',
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      VIRUSTOTAL_API_KEY: 'test-virustotal-key',
      GOOGLE_SAFE_BROWSING_API_KEY: 'test-safe-browsing-key',
      // off unless a test turns it on, whatever api/.env says
      LLM_SPACE_URL: '',
      LLM_API_KEY: '',
      CORS_ORIGIN: 'http://localhost:3000',
      RATE_LIMIT_MAX: '1000',
      SCAN_RATE_LIMIT_MAX: '1000',
    },
  },
})
