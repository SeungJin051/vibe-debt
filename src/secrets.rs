//! Deterministic secret/credential leak detector.
//! Blocks hardcoded keys, tokens, private key blocks, and credential-bearing URIs
//! while allowing plain environment variable names and placeholders.

use regex::Regex;
use serde::Serialize;
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SecretFinding {
    pub id: String,
    pub line: usize,
    pub preview: String,
}

struct SecretRule {
    id: &'static str,
    regex: Regex,
}

fn secret_rules() -> &'static Vec<SecretRule> {
    static RULES: OnceLock<Vec<SecretRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        let specs: &[(&str, &str)] = &[
            ("private-key-block", r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
            ("aws-access-key", r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
            ("github-token", r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b"),
            ("github-pat", r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
            ("openai-or-stripe-key", r"\b(?:sk|rk)_(?:live|test|proj)_[A-Za-z0-9_-]{16,}\b|\bsk-[A-Za-z0-9_-]{24,}\b"),
            ("slack-token", r"\bxox[baprs]-[A-Za-z0-9-]{16,}\b"),
            ("google-api-key", r"\bAIza[0-9A-Za-z_-]{35}\b"),
            ("db-uri-with-password", r"(?i)\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp)://[^:\s/`'\x22]+:[^@\s/`'\x22]{3,}@[^\s/`'\x22]+"),
            ("jwt-bearer", r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
        ];
        specs
            .iter()
            .map(|(id, pat)| SecretRule {
                id,
                regex: Regex::new(pat).expect("valid secret regex"),
            })
            .collect()
    })
}

fn placeholder_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(?:your[_-]?|example|placeholder|changeme|dummy|sample|redacted|\*{3,}|xxx+|<[^>]+>|\$\{[^}]+\})")
            .expect("valid placeholder regex")
    })
}

pub fn detect_secrets(text: &str) -> Vec<SecretFinding> {
    let mut findings = Vec::new();
    let normalized = text.replace("\r\n", "\n");
    let rules = secret_rules();
    let placeholder = placeholder_re();

    for (idx, line) in normalized.split('\n').enumerate() {
        for rule in rules {
            for m in rule.regex.find_iter(line) {
                let raw = m.as_str();
                if placeholder.is_match(raw) {
                    continue;
                }
                let chars: Vec<char> = raw.chars().collect();
                let preview = if chars.len() > 10 {
                    let head: String = chars[..4].iter().collect();
                    let tail: String = chars[chars.len() - 3..].iter().collect();
                    format!("{head}...{tail}")
                } else {
                    "***".to_string()
                };
                findings.push(SecretFinding {
                    id: rule.id.to_string(),
                    line: idx + 1,
                    preview,
                });
            }
        }
    }

    findings
}
