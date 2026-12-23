//! YAML frontmatter parser/serializer, marker merger, wikilink, anchor,
//! schema ERD, pipeline, flow-step, connection-contract, and CS concept extractors.

use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};
use std::sync::OnceLock;

pub const AUTO_START_MARKER: &str = "<!-- vibedebt:auto:start -->";
pub const AUTO_END_MARKER: &str = "<!-- vibedebt:auto:end -->";

pub const PREFERRED_KEY_ORDER: &[&str] = &[
    "vibedebt_type",
    "status",
    "generated_by",
    "repo",
    "layer",
    "provider",
    "engine",
    "region",
    "env",
    "trigger",
    "table_count",
    "source_files",
    "source_commit",
    "updated_at",
    "verified_at",
    "tags",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FmValue {
    Scalar(String),
    List(Vec<String>),
}

impl FmValue {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            FmValue::Scalar(s) => Some(s.as_str()),
            FmValue::List(_) => None,
        }
    }

    pub fn as_list(&self) -> Vec<String> {
        match self {
            FmValue::List(v) => v.clone(),
            FmValue::Scalar(s) if !s.is_empty() => vec![s.clone()],
            _ => vec![],
        }
    }
}

pub type FrontmatterData = BTreeMap<String, FmValue>;

#[derive(Debug, Clone)]
pub struct ParsedFrontmatter {
    pub data: FrontmatterData,
    pub body: String,
    pub has_frontmatter: bool,
}

#[derive(Debug, Clone)]
pub struct AutoBlockParts {
    pub before: String,
    pub auto: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchemaFk {
    pub column: String,
    pub target_table: String,
    pub target_column: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchemaTable {
    pub name: String,
    pub pk: String,
    pub columns: Vec<String>,
    pub fks: Vec<SchemaFk>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchemaRelation {
    pub from_table: String,
    pub from_column: String,
    pub to_table: String,
    pub to_column: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchemaGraph {
    pub tables: Vec<SchemaTable>,
    pub relations: Vec<SchemaRelation>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PipelineStage {
    pub name: String,
    pub condition: String,
    pub runs: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileLineAnchor {
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FlowStep {
    pub step: usize,
    pub target: String,
    pub targets: Vec<String>,
    pub anchor: String,
    pub text: String,
    #[serde(default)]
    pub target_id: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionContract {
    pub target: String,
    pub direction: String,
    pub contract: String,
    pub failure: String,
    pub anchor: String,
    #[serde(default)]
    pub target_id: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConceptItem {
    pub term: String,
    pub detail: String,
    pub link: String,
}

fn unquote(value: &str) -> String {
    let trimmed = value.trim();
    if (trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2)
        || (trimmed.starts_with('\'') && trimmed.ends_with('\'') && trimmed.len() >= 2)
    {
        return trimmed[1..trimmed.len() - 1].to_string();
    }
    trimmed.to_string()
}

fn format_scalar(value: &str) -> String {
    static NEEDS_QUOTE: OnceLock<Regex> = OnceLock::new();
    let re = NEEDS_QUOTE.get_or_init(|| {
        Regex::new(r#"[:#\[\]{},&*?|>!%@`"'\\]|^\s|\s$|(?i)^(?:true|false|null|~)$"#).unwrap()
    });
    if value.is_empty() || re.is_match(value) {
        serde_json::to_string(value).unwrap_or_else(|_| format!("\"{value}\""))
    } else {
        value.to_string()
    }
}

pub fn parse_frontmatter(markdown: &str) -> ParsedFrontmatter {
    let normalized = markdown.replace("\r\n", "\n");
    if !normalized.starts_with("---\n") {
        return ParsedFrontmatter {
            data: BTreeMap::new(),
            body: normalized,
            has_frontmatter: false,
        };
    }

    let end_idx = normalized[4..].find("\n---\n").map(|i| i + 4);
    let eof_end_idx = if normalized.ends_with("\n---") {
        Some(normalized.len() - 4)
    } else {
        None
    };
    let Some(close_idx) = end_idx.or(eof_end_idx) else {
        return ParsedFrontmatter {
            data: BTreeMap::new(),
            body: normalized,
            has_frontmatter: false,
        };
    };

    let raw_yaml = &normalized[4..close_idx];
    let body = if let Some(idx) = end_idx {
        normalized[idx + 5..].to_string()
    } else {
        String::new()
    };

    static LIST_RE: OnceLock<Regex> = OnceLock::new();
    static KEY_RE: OnceLock<Regex> = OnceLock::new();
    let list_re = LIST_RE.get_or_init(|| Regex::new(r"^\s*-\s+(.*)$").unwrap());
    let key_re = KEY_RE.get_or_init(|| Regex::new(r"^([A-Za-z0-9_-]+):\s*(.*)$").unwrap());

    let mut data: FrontmatterData = BTreeMap::new();
    let mut current_list_key: Option<String> = None;

    for raw_line in raw_yaml.split('\n') {
        let line = raw_line.trim_end();
        if line.trim().is_empty() || line.trim().starts_with('#') {
            continue;
        }
        if let Some(caps) = list_re.captures(line) {
            if let Some(ref key) = current_list_key {
                if let Some(FmValue::List(vec)) = data.get_mut(key) {
                    vec.push(unquote(&caps[1]));
                    continue;
                }
            }
        }
        if let Some(caps) = key_re.captures(line) {
            let key = caps[1].to_string();
            let val = caps[2].trim();
            if val.is_empty() {
                data.insert(key.clone(), FmValue::List(Vec::new()));
                current_list_key = Some(key);
            } else if val.starts_with('[') && val.ends_with(']') {
                let inner = val[1..val.len() - 1].trim();
                let items = if inner.is_empty() {
                    vec![]
                } else {
                    inner
                        .split(',')
                        .map(unquote)
                        .filter(|s| !s.is_empty())
                        .collect()
                };
                data.insert(key, FmValue::List(items));
                current_list_key = None;
            } else {
                data.insert(key, FmValue::Scalar(unquote(val)));
                current_list_key = None;
            }
        } else {
            current_list_key = None;
        }
    }

    ParsedFrontmatter {
        data,
        body,
        has_frontmatter: true,
    }
}

pub fn serialize_frontmatter(data: &FrontmatterData, body: &str) -> String {
    let mut keys: Vec<String> = Vec::new();
    for &k in PREFERRED_KEY_ORDER {
        if data.contains_key(k) {
            keys.push(k.to_string());
        }
    }
    for k in data.keys() {
        if !PREFERRED_KEY_ORDER.contains(&k.as_str()) {
            keys.push(k.clone());
        }
    }

    let mut lines = vec!["---".to_string()];
    for key in keys {
        let Some(val) = data.get(&key) else { continue };
        match val {
            FmValue::List(items) => {
                if items.is_empty() {
                    lines.push(format!("{key}: []"));
                } else if key == "source_files" {
                    lines.push(format!("{key}:"));
                    for item in items {
                        lines.push(format!("  - {}", format_scalar(item)));
                    }
                } else {
                    let formatted: Vec<String> = items.iter().map(|i| format_scalar(i)).collect();
                    lines.push(format!("{key}: [{}]", formatted.join(", ")));
                }
            }
            FmValue::Scalar(s) => {
                lines.push(format!("{key}: {}", format_scalar(s)));
            }
        }
    }
    lines.push("---".to_string());

    let clean_body = body.trim_start_matches('\n');
    if clean_body.ends_with('\n') {
        format!("{}\n\n{}", lines.join("\n"), clean_body)
    } else {
        format!("{}\n\n{}\n", lines.join("\n"), clean_body)
    }
}

pub fn extract_wikilinks(markdown: &str) -> Vec<String> {
    static FENCE_RE: OnceLock<Regex> = OnceLock::new();
    static INLINE_RE: OnceLock<Regex> = OnceLock::new();
    static WIKI_RE: OnceLock<Regex> = OnceLock::new();
    let fence_re = FENCE_RE.get_or_init(|| Regex::new(r"(?s)```.*?```").unwrap());
    let inline_re = INLINE_RE.get_or_init(|| Regex::new(r"`[^`\n]+`").unwrap());
    let wiki_re =
        WIKI_RE.get_or_init(|| Regex::new(r"\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]").unwrap());

    let without_fences = fence_re.replace_all(markdown, "");
    let without_inline = inline_re.replace_all(&without_fences, "");
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in wiki_re.captures_iter(&without_inline) {
        let target = caps[1].trim();
        if !target.is_empty() && seen.insert(target.to_string()) {
            out.push(target.to_string());
        }
    }
    out
}

pub fn extract_title(body: &str, fallback: &str) -> String {
    static TITLE_RE: OnceLock<Regex> = OnceLock::new();
    let re = TITLE_RE.get_or_init(|| Regex::new(r"(?m)^#\s+(.+)$").unwrap());
    re.captures(body)
        .map(|c| c[1].trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

pub fn split_auto_block(body: &str) -> Option<AutoBlockParts> {
    let start_idx = body.find(AUTO_START_MARKER)?;
    let end_idx = body.find(AUTO_END_MARKER)?;
    if end_idx < start_idx {
        return None;
    }
    Some(AutoBlockParts {
        before: body[..start_idx].to_string(),
        auto: body[start_idx + AUTO_START_MARKER.len()..end_idx]
            .trim()
            .to_string(),
        after: body[end_idx + AUTO_END_MARKER.len()..].to_string(),
    })
}

pub fn replace_auto_block(body: &str, new_auto_content: &str) -> Result<String, String> {
    let parts = split_auto_block(body).ok_or_else(|| {
        format!(
            "Missing or malformed auto markers ({AUTO_START_MARKER} ... {AUTO_END_MARKER}). Refusing to overwrite human-edited file."
        )
    })?;
    Ok(format!(
        "{}{}\n{}\n{}{}",
        parts.before,
        AUTO_START_MARKER,
        new_auto_content.trim(),
        AUTO_END_MARKER,
        parts.after
    ))
}

pub fn extract_guardrails(body: &str) -> Vec<String> {
    static BULLET_RE: OnceLock<Regex> = OnceLock::new();
    let bullet_re = BULLET_RE.get_or_init(|| Regex::new(r"^[-*]\s+(.+)$").unwrap());

    let mut out = Vec::new();
    let mut in_section = false;
    for raw_line in body.replace("\r\n", "\n").split('\n') {
        let line = raw_line.trim();
        if let Some(rest) = line.strip_prefix("## ") {
            let heading = rest.trim().to_lowercase();
            in_section = heading.contains("guardrail")
                || heading.contains("레거시 주의점")
                || heading.contains("주의점");
            continue;
        }
        if !in_section || line.is_empty() || line.starts_with("<!--") {
            continue;
        }
        if let Some(caps) = bullet_re.captures(line) {
            let text = caps[1].trim();
            if !text.is_empty() && !text.starts_with("<!--") {
                out.push(text.to_string());
            }
        }
    }
    out
}

pub fn extract_human_sections(body: &str) -> String {
    static COMMENT_RE: OnceLock<Regex> = OnceLock::new();
    let re = COMMENT_RE.get_or_init(|| Regex::new(r"(?s)<!--.*?-->").unwrap());
    let raw = split_auto_block(body).map(|p| p.after).unwrap_or_default();
    re.replace_all(&raw, "").trim().to_string()
}

fn clean_cell(raw: &str) -> String {
    raw.replace('`', "").replace("**", "").trim().to_string()
}

struct MdTable {
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
}

fn split_md_row(row: &str) -> Vec<String> {
    let trimmed = row.trim();
    let stripped = trimmed
        .strip_prefix('|')
        .unwrap_or(trimmed)
        .strip_suffix('|')
        .unwrap_or(trimmed);
    stripped.split('|').map(|c| c.trim().to_string()).collect()
}

fn parse_markdown_tables(markdown: &str) -> Vec<MdTable> {
    static SEP_RE: OnceLock<Regex> = OnceLock::new();
    let sep_re = SEP_RE.get_or_init(|| Regex::new(r"^\s*\|?[\s:-]+\|").unwrap());
    let normalized = markdown.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    let mut tables = Vec::new();
    let mut i = 0;

    while i < lines.len() {
        if lines[i].contains('|') && i + 1 < lines.len() && sep_re.is_match(lines[i + 1]) {
            let headers = split_md_row(lines[i]);
            i += 2;
            let mut rows = Vec::new();
            while i < lines.len() && lines[i].contains('|') && !lines[i].trim().is_empty() {
                rows.push(split_md_row(lines[i]));
                i += 1;
            }
            tables.push(MdTable { headers, rows });
            continue;
        }
        i += 1;
    }
    tables
}

fn find_col_index(headers: &[String], patterns: &[&str], fallback: Option<usize>) -> Option<usize> {
    for (i, h) in headers.iter().enumerate() {
        let low = clean_cell(h).to_lowercase();
        if patterns.iter().any(|p| low.contains(p)) {
            return Some(i);
        }
    }
    fallback
}

pub fn extract_schema_graph(markdown: &str) -> SchemaGraph {
    static FK_RE: OnceLock<Regex> = OnceLock::new();
    let fk_re = FK_RE.get_or_init(|| {
        Regex::new(r"([A-Za-z0-9_]+)\s*(?:->|→)\s*([A-Za-z0-9_]+)(?:\.([A-Za-z0-9_]+))?").unwrap()
    });

    let md_tables = parse_markdown_tables(markdown);
    let Some(target) = md_tables.iter().find(|t| {
        t.headers.iter().any(|h| {
            let low = clean_cell(h).to_lowercase();
            low.contains("table") || low.contains("테이블") || low.contains("entity")
        })
    }) else {
        return SchemaGraph {
            tables: vec![],
            relations: vec![],
        };
    };

    let name_idx = find_col_index(&target.headers, &["table", "테이블", "entity"], Some(0)).unwrap_or(0);
    let pk_idx = find_col_index(&target.headers, &["pk", "primary", "기본키"], None);
    let fk_idx = find_col_index(&target.headers, &["fk", "relation", "외래키", "관계", "ref"], None);
    let mut cols_idx = find_col_index(&target.headers, &["column", "field", "컬럼", "필드"], None);
    if cols_idx.is_none() {
        for i in 0..target.headers.len() {
            if Some(i) != Some(name_idx) && Some(i) != pk_idx && Some(i) != fk_idx {
                cols_idx = Some(i);
                break;
            }
        }
    }

    let mut tables = Vec::new();
    let mut relations = Vec::new();
    for row in &target.rows {
        let name = row.get(name_idx).map(|s| clean_cell(s)).unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        let pk = pk_idx
            .and_then(|i| row.get(i))
            .map(|s| clean_cell(s))
            .unwrap_or_default();
        let columns_raw = cols_idx
            .and_then(|i| row.get(i))
            .map(|s| clean_cell(s))
            .unwrap_or_default();
        let fk_raw = if let Some(idx) = fk_idx {
            row.get(idx).map(|s| clean_cell(s)).unwrap_or_default()
        } else {
            row.iter()
                .enumerate()
                .filter(|(idx, _)| *idx != name_idx)
                .map(|(_, c)| clean_cell(c))
                .collect::<Vec<_>>()
                .join(", ")
        };

        let columns: Vec<String> = columns_raw
            .split(',')
            .map(|c| c.trim().to_string())
            .filter(|c| !c.is_empty() && c != "-" && c != "—")
            .collect();

        let mut fks = Vec::new();
        if !fk_raw.is_empty() && fk_raw != "-" && fk_raw != "—" {
            for caps in fk_re.captures_iter(&fk_raw) {
                let fk = SchemaFk {
                    column: caps[1].to_string(),
                    target_table: caps[2].to_string(),
                    target_column: caps.get(3).map(|m| m.as_str()).unwrap_or("id").to_string(),
                };
                relations.push(SchemaRelation {
                    from_table: name.clone(),
                    from_column: fk.column.clone(),
                    to_table: fk.target_table.clone(),
                    to_column: fk.target_column.clone(),
                });
                fks.push(fk);
            }
        }
        tables.push(SchemaTable {
            name,
            pk,
            columns,
            fks,
        });
    }

    SchemaGraph { tables, relations }
}

pub fn extract_pipeline_stages(markdown: &str) -> Vec<PipelineStage> {
    let md_tables = parse_markdown_tables(markdown);
    let Some(target) = md_tables.iter().find(|t| {
        t.headers.iter().any(|h| {
            let low = clean_cell(h).to_lowercase();
            low.contains("stage") || low.contains("job") || low.contains("step") || low.contains("단계")
        })
    }) else {
        return vec![];
    };

    let name_idx = find_col_index(&target.headers, &["stage", "job", "step", "단계"], Some(0)).unwrap_or(0);
    let cond_idx = find_col_index(&target.headers, &["condition", "trigger", "when", "조건", "트리거"], None);
    let runs_idx = find_col_index(&target.headers, &["run", "command", "tool", "script", "실행", "명령"], None);
    let tgt_idx = find_col_index(&target.headers, &["target", "runner", "region", "env", "대상", "리전"], None);

    target
        .rows
        .iter()
        .filter_map(|row| {
            let name = row.get(name_idx).map(|s| clean_cell(s)).unwrap_or_default();
            if name.is_empty() {
                return None;
            }
            Some(PipelineStage {
                name,
                condition: cond_idx.and_then(|i| row.get(i)).map(|s| clean_cell(s)).unwrap_or_default(),
                runs: runs_idx.and_then(|i| row.get(i)).map(|s| clean_cell(s)).unwrap_or_default(),
                target: tgt_idx.and_then(|i| row.get(i)).map(|s| clean_cell(s)).unwrap_or_default(),
            })
        })
        .collect()
}

pub fn extract_file_line_anchors(markdown: &str) -> Vec<FileLineAnchor> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"(?m)(?:^|[\s`(\[])([A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)+\.[A-Za-z0-9]{1,10}):(\d+)(?:$|[\s`),\]])").unwrap()
    });
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in re.captures_iter(markdown) {
        let file = caps[1].to_string();
        let Ok(line) = caps[2].parse::<usize>() else {
            continue;
        };
        if line == 0 {
            continue;
        }
        let key = format!("{file}:{line}");
        if seen.insert(key) {
            out.push(FileLineAnchor { file, line });
        }
    }
    out
}

fn strip_wikilink_markup(text: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]").unwrap());
    re.replace_all(text, |caps: &regex::Captures| {
        caps.get(2)
            .map(|m| m.as_str())
            .unwrap_or(&caps[1])
            .to_string()
    })
    .to_string()
}

pub fn extract_flow_steps(markdown: &str) -> Vec<FlowStep> {
    static STEP_RE: OnceLock<Regex> = OnceLock::new();
    let step_re = STEP_RE.get_or_init(|| Regex::new(r"^(\d+)\.\s+(.+)$").unwrap());

    let mut steps = Vec::new();
    let mut in_flow = false;
    for raw_line in markdown.replace("\r\n", "\n").split('\n') {
        let trimmed = raw_line.trim();
        if let Some(rest) = trimmed.strip_prefix("## ") {
            let heading = rest.trim().to_lowercase();
            in_flow = heading.contains("execution flow")
                || heading.contains("flow")
                || heading.contains("실행 흐름")
                || heading.contains("실행 경로");
            continue;
        }
        if !in_flow {
            continue;
        }
        let Some(caps) = step_re.captures(trimmed) else {
            continue;
        };
        let step_num = caps[1].parse::<usize>().unwrap_or(0);
        let text = caps[2].trim();
        let links = extract_wikilinks(text);
        let anchors = extract_file_line_anchors(text);
        steps.push(FlowStep {
            step: step_num,
            target: links.first().cloned().unwrap_or_default(),
            targets: links,
            anchor: anchors
                .first()
                .map(|a| format!("{}:{}", a.file, a.line))
                .unwrap_or_default(),
            text: strip_wikilink_markup(text),
            target_id: String::new(),
        });
    }
    steps
}

pub fn extract_connection_contracts(markdown: &str) -> Vec<ConnectionContract> {
    static FENCE_RE: OnceLock<Regex> = OnceLock::new();
    static LEADING_RE: OnceLock<Regex> = OnceLock::new();
    static BARE_LIST_RE: OnceLock<Regex> = OnceLock::new();
    let fence_re = FENCE_RE.get_or_init(|| Regex::new(r"(?s)```.*?```").unwrap());
    let leading_re = LEADING_RE.get_or_init(|| Regex::new(r"^(?:[-*]|\d+\.)\s+").unwrap());
    let bare_list_re = BARE_LIST_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:callers?|callees?|modules?|concepts?|flows?|호출|모듈|개념)\s*:").unwrap()
    });

    let normalized = markdown.replace("\r\n", "\n");
    let mut order: Vec<String> = Vec::new();
    let mut map: BTreeMap<String, ConnectionContract> = BTreeMap::new();

    for tbl in parse_markdown_tables(&normalized) {
        let Some(target_idx) = find_col_index(&tbl.headers, &["target", "node", "module", "대상", "연결", "노드"], None) else {
            continue;
        };
        let Some(contract_idx) = find_col_index(&tbl.headers, &["contract", "payload", "data", "role", "계약", "전달", "설명", "역할"], None) else {
            continue;
        };
        let failure_idx = find_col_index(&tbl.headers, &["failure", "error", "risk", "impact", "실패", "장애", "전파", "영향"], None);
        let dir_idx = find_col_index(&tbl.headers, &["dir", "direction", "type", "방향", "관계"], None);

        for row in &tbl.rows {
            let target_cell = row.get(target_idx).map(|s| s.as_str()).unwrap_or("");
            let links = extract_wikilinks(target_cell);
            let target_key = links
                .first()
                .cloned()
                .unwrap_or_else(|| clean_cell(target_cell));
            if target_key.is_empty() {
                continue;
            }
            let contract = row.get(contract_idx).map(|s| clean_cell(s)).unwrap_or_default();
            let failure = failure_idx
                .and_then(|i| row.get(i))
                .map(|s| clean_cell(s))
                .unwrap_or_default();
            let direction = dir_idx
                .and_then(|i| row.get(i))
                .map(|s| clean_cell(s).to_lowercase())
                .unwrap_or_default();
            let anchors = extract_file_line_anchors(&row.join(" "));
            let key = target_key.to_lowercase();
            if !map.contains_key(&key) {
                order.push(key.clone());
            }
            map.insert(
                key,
                ConnectionContract {
                    target: target_key,
                    direction,
                    contract,
                    failure,
                    anchor: anchors
                        .first()
                        .map(|a| format!("{}:{}", a.file, a.line))
                        .unwrap_or_default(),
                    target_id: String::new(),
                },
            );
        }
    }

    let without_fences = fence_re.replace_all(&normalized, "");
    for raw_line in without_fences.split('\n') {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('|') {
            continue;
        }
        let links = extract_wikilinks(line);
        if links.is_empty() {
            continue;
        }
        let cleaned = strip_wikilink_markup(&leading_re.replace(line, "").replace("**", ""))
            .trim()
            .to_string();
        let is_bare = bare_list_re.is_match(&cleaned) && cleaned.chars().count() < 70;
        let anchors = extract_file_line_anchors(line);
        for link in links {
            let key = link.to_lowercase();
            if !map.contains_key(&key) && !is_bare && cleaned.chars().count() > 10 {
                order.push(key.clone());
                map.insert(
                    key,
                    ConnectionContract {
                        target: link,
                        direction: String::new(),
                        contract: cleaned.clone(),
                        failure: String::new(),
                        anchor: anchors
                            .first()
                            .map(|a| format!("{}:{}", a.file, a.line))
                            .unwrap_or_default(),
                        target_id: String::new(),
                    },
                );
            }
        }
    }

    order.into_iter().filter_map(|k| map.remove(&k)).collect()
}

pub fn extract_concepts(markdown: &str) -> Vec<ConceptItem> {
    static HEADING_RE: OnceLock<Regex> = OnceLock::new();
    static BULLET_RE: OnceLock<Regex> = OnceLock::new();
    static BOLD_RE: OnceLock<Regex> = OnceLock::new();
    static WIKI_RE: OnceLock<Regex> = OnceLock::new();
    static CODE_RE: OnceLock<Regex> = OnceLock::new();

    let heading_re = HEADING_RE.get_or_init(|| {
        Regex::new(r"(?i)^##\s+(?:Key\s+Concepts(?:\s*&\s*CS\s+Foundations)?|CS\s+Foundations(?:\s*&\s*Concepts)?|Core\s+Concepts|Underlying\s+Concepts|Design\s+Principles|핵심\s*개념(?:\s*&\s*CS\s*지식)?|CS\s*지식(?:\s*및\s*원리)?|설계\s*원리)").unwrap()
    });
    let bullet_re = BULLET_RE.get_or_init(|| Regex::new(r"^(?:[-*]|\d+\.)\s+(.+)$").unwrap());
    let bold_re = BOLD_RE.get_or_init(|| Regex::new(r"^\*\*(.+?)\*\*\s*(?:[:—–-]\s*|\s+—\s+)(.+)$").unwrap());
    let wiki_re = WIKI_RE.get_or_init(|| {
        Regex::new(r"^\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\](?:\s*(?:[:—–-]\s*)(.+))?$").unwrap()
    });
    let code_re = CODE_RE.get_or_init(|| Regex::new(r"^`([^`]+)`\s*(?:[:—–-]\s*)(.+)$").unwrap());

    let mut out = Vec::new();
    let mut in_section = false;
    let mut in_fence = false;

    for raw_line in markdown.replace("\r\n", "\n").split('\n') {
        let trimmed = raw_line.trim();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        if trimmed.starts_with("## ") {
            if heading_re.is_match(trimmed) {
                in_section = true;
            } else if in_section {
                break;
            }
            continue;
        }
        if !in_section || trimmed.is_empty() || trimmed.starts_with("<!--") || trimmed.starts_with('|') {
            continue;
        }
        let Some(b_caps) = bullet_re.captures(trimmed) else {
            continue;
        };
        let item = b_caps[1].trim();
        if item.is_empty() {
            continue;
        }

        if let Some(c) = bold_re.captures(item) {
            let links = extract_wikilinks(item);
            out.push(ConceptItem {
                term: c[1].trim().to_string(),
                detail: c[2].trim().to_string(),
                link: links.first().cloned().unwrap_or_default(),
            });
            continue;
        }
        if let Some(c) = wiki_re.captures(item) {
            let target = c[1].trim().to_string();
            let label = c.get(2).map(|m| m.as_str().trim().to_string()).unwrap_or_else(|| target.clone());
            let detail = c.get(3).map(|m| m.as_str().trim().to_string()).unwrap_or_default();
            out.push(ConceptItem {
                term: label,
                detail,
                link: target,
            });
            continue;
        }
        if let Some(c) = code_re.captures(item) {
            out.push(ConceptItem {
                term: c[1].trim().to_string(),
                detail: c[2].trim().to_string(),
                link: String::new(),
            });
            continue;
        }
        let links = extract_wikilinks(item);
        out.push(ConceptItem {
            term: String::new(),
            detail: item.to_string(),
            link: links.first().cloned().unwrap_or_default(),
        });
    }

    out
}
