import 'dotenv/config'

// if some called for env variables missing thats how we throw an error
const missing: string[] = []

function required(name: string): string {
    const value = process.env[name]
    if (!value) {
        missing.push(name)
        return ''
    }
    return value
}

// optionalNumber: integer env var with a fallback; options.min defaults to 1
function optionalNumber(name: string, fallback: number, options: { min?: number } = {}): number {
    const min = options.min ?? 1
    const value = process.env[name]
    if (value === undefined || value.trim() === '') return fallback
    const n = Number(value)
    if (!Number.isInteger(n) || n < min)
        throw new Error(
            `Environment variable ${name} must be an integer of at least ${min}, got: ${value}`
        )
    return n
}

function optionalStringArray(name: string, fallback: string[]): string[] {
    const v = process.env[name]
    return v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback
}

// optionalString(name)
// helper for settings a deployment may simply not use — Google sign-in is off
// unless a client id is configured, so this returns undefined instead of throwing
function optionalString(name: string): string | undefined {
    const v = process.env[name]?.trim()
    return v ? v : undefined
}

const DURATION_UNIT_MS: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
}

// optionalDuration(name, fallback)
// helper for token TTLs, e.g. "15m", "1h", "7d" — returns both the raw
// string (for jsonwebtoken's expiresIn) and the millisecond value (for
// cookie maxAge), so the two never drift apart
function optionalDuration(name: string, fallback: string): { raw: string; ms: number } {
    const raw = process.env[name] ?? fallback
    const match = /^(\d+)(s|m|h|d)$/.exec(raw)
    if (!match)
        throw new Error(`Environment variable ${name} must look like "15m", "1h", or "7d", got: ${raw}`)
    const [, amount, unit] = match as unknown as [string, string, string]
    return { raw, ms: Number(amount) * DURATION_UNIT_MS[unit]! }
}

function optionalEnum<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
    const v = process.env[name]?.trim()
    if (!v) return fallback
    if (!(allowed as readonly string[]).includes(v))
        throw new Error(`Environment variable ${name} must be one of ${allowed.join(', ')}, got: ${v}`)
    return v as T
}

// trailing slashes on a pasted dashboard value would turn every allowed origin
// into one the browser never sends, so they are stripped here once
function normalizeOrigin(origin: string): string {
    return origin.replace(/\/+$/, '')
}

export const env = {
    // server
    PORT: optionalNumber('PORT', 8080),
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    CORS_ORIGIN: optionalStringArray('CORS_ORIGIN', [
        'http://localhost:5173',
        'http://localhost:3000',
    ]).map(normalizeOrigin),
    // Number of reverse proxies in front of the API (Render's load balancer
    // is 1). 0 means X-Forwarded-For is ignored; trusting it without a proxy
    // would let clients pick their own IP and dodge rate limits.
    TRUST_PROXY: optionalNumber('TRUST_PROXY', 0, { min: 0 }),
    // "lax" when the web app proxies /api (same site, the default); "none"
    // only if browsers call the API directly from another site.
    COOKIE_SAMESITE: optionalEnum('COOKIE_SAMESITE', ['lax', 'strict', 'none'] as const, 'lax'),
    // auth 
    JWT_SECRET: required('JWT_SECRET'),
    REFRESH_SECRET: required('REFRESH_SECRET'),
    ACCESS_TOKEN_TTL: optionalDuration('ACCESS_TOKEN_TTL', '15m'),
    REFRESH_TOKEN_TTL: optionalDuration('REFRESH_TOKEN_TTL', '7d'),
    GOOGLE_CLIENT_ID: optionalString('GOOGLE_CLIENT_ID'),

    // database (MongoDB, e.g. an Atlas connection string)
    MONGODB_URI: required('MONGODB_URI'),
    // optional database name; otherwise the one in the URI, else "phishlens"
    MONGODB_DB: optionalString('MONGODB_DB'),
    // Optional DNS servers for resolving mongodb+srv:// hosts, e.g. "1.1.1.1,8.8.8.8".
    // Only needed where Node's resolver can't do SRV lookups (some VPN/WARP setups).
    DNS_SERVERS: optionalStringArray('DNS_SERVERS', []),

    // threat-intel APIs, used by the scan endpoints
    VIRUSTOTAL_API_KEY: optionalString('VIRUSTOTAL_API_KEY'),
    GOOGLE_SAFE_BROWSING_API_KEY: optionalString('GOOGLE_SAFE_BROWSING_API_KEY'),

    // AI scam check for messages; off while LLM_SPACE_URL is unset
    LLM_SPACE_URL: optionalString('LLM_SPACE_URL'),
    LLM_API_KEY: optionalString('LLM_API_KEY'),
    LLM_TIMEOUT_MS: optionalNumber('LLM_TIMEOUT_MS', 10_000),

    // failed sign-in attempts per window, per client IP
    RATE_LIMIT_WINDOW_MINUTES: optionalNumber('RATE_LIMIT_WINDOW_MINUTES', 15),
    RATE_LIMIT_MAX: optionalNumber('RATE_LIMIT_MAX', 10),
    // scans per window, per signed-in user (or per IP when anonymous); keeps
    // the free VirusTotal / Safe Browsing quotas from being burned through
    SCAN_RATE_LIMIT_MAX: optionalNumber('SCAN_RATE_LIMIT_MAX', 30),
} as const

if (missing.length > 0) {
    throw new Error(
        `Missing required environment variable${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. ` +
        `Set ${missing.length > 1 ? 'them' : 'it'} in the host's environment (Render: Settings > Environment) or in api/.env locally.`
    )
}
