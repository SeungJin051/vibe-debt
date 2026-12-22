/**
 * Zero-dependency deterministic secret/credential leak detector for vibedebt.
 * Blocks hardcoded keys, tokens, private key blocks, and credential-bearing URIs
 * while allowing plain environment variable names (e.g. `DATABASE_URL`, `OPENAI_API_KEY`).
 */

const SECRET_PATTERNS = [
  { id: 'private-key-block', regex: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g },
  { id: 'aws-access-key', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'github-token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { id: 'github-pat', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { id: 'openai-or-stripe-key', regex: /\b(?:sk|rk)_(?:live|test|proj)_[A-Za-z0-9_-]{16,}\b|\bsk-[A-Za-z0-9_-]{24,}\b/g },
  { id: 'slack-token', regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g },
  { id: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  {
    id: 'db-uri-with-password',
    regex: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/[^:\s/`'"]+:[^@\s/`'"]{3,}@[^\s/`'"]+/gi,
  },
  { id: 'jwt-bearer', regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
];

const PLACEHOLDER_RE = /(?:your[_-]?|example|placeholder|changeme|dummy|sample|redacted|\*{3,}|xxx+|<[^>]+>|\$\{[^}]+\})/i;

/**
 * Scan text for suspected hardcoded secrets.
 * Returns array of `{ id, line, preview }` findings (never returns full secret values).
 */
export function detectSecrets(text) {
  const findings = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of SECRET_PATTERNS) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(line)) !== null) {
        const raw = match[0];
        if (PLACEHOLDER_RE.test(raw)) continue;
        const masked = raw.length > 10 ? `${raw.slice(0, 4)}...${raw.slice(-3)}` : '***';
        findings.push({
          id: rule.id,
          line: i + 1,
          preview: masked,
        });
      }
    }
  }

  return findings;
}
