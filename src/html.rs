//! Self-contained single-file HTML compiler (`vibe-debt build`).
//! Compacts and memoizes embedded 2-Pane viewer assets via `include_str!` once per process,
//! producing zero-CDN offline `atlas.html` with XSS-safe JSON splicing.

use crate::config::{resolve_repo_context, ContextOverrides, RepoContext};
use crate::frontmatter::{
    extract_concepts, extract_connection_contracts, extract_flow_steps, extract_guardrails,
    extract_human_sections, extract_pipeline_stages, extract_schema_graph, extract_title,
    extract_wikilinks, parse_frontmatter, split_auto_block, ConceptItem, ConnectionContract,
    FlowStep, FrontmatterData, PipelineStage, SchemaGraph,
};
use crate::scan::detect_repo_profile;
use crate::shared::{normalize_key, rel_posix, walk_markdown};
use crate::stale::{check_stale, DriftedAnchor, PreloadedNote};
use chrono::Utc;
use regex::Regex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const RAW_CSS: &str = include_str!("../assets/viewer/style.css");
const RAW_JS: &str = include_str!("../assets/viewer/app.js");

fn compact_css() -> &'static str {
    static CSS: OnceLock<String> = OnceLock::new();
    CSS.get_or_init(|| {
        let block_comment = Regex::new(r"(?s)/\*.*?\*/").unwrap();
        let ws = Regex::new(r"\s+").unwrap();
        let punct = Regex::new(r"\s*([{}:;,>])\s*").unwrap();
        let s1 = block_comment.replace_all(RAW_CSS, "");
        let s2 = ws.replace_all(&s1, " ");
        let s3 = punct.replace_all(&s2, "$1");
        s3.replace(";}", "}").trim().to_string()
    })
}

fn compact_js() -> &'static str {
    static JS: OnceLock<String> = OnceLock::new();
    JS.get_or_init(|| {
        let block_comment = Regex::new(r"(?ms)^[ \t]*/\*.*?\*/[ \t]*$").unwrap();
        let stripped = block_comment.replace_all(RAW_JS, "");
        stripped
            .lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty() && !l.starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n")
    })
}

fn escape_json_for_script(val: &impl Serialize) -> String {
    let raw = serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string());
    raw.replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('&', "\\u0026")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AtlasNode {
    pub id: String,
    pub slug: String,
    pub rel_path: String,
    #[serde(rename = "type")]
    pub note_type: String,
    pub status: String,
    pub verified_at: String,
    pub generated_by: String,
    pub title: String,
    pub summary: String,
    pub layers: Vec<String>,
    pub provider: String,
    pub engine: String,
    pub region: String,
    pub env: String,
    pub trigger: String,
    pub table_count: usize,
    pub schema_graph: Option<SchemaGraph>,
    pub pipeline_stages: Vec<PipelineStage>,
    pub flow_steps: Vec<FlowStep>,
    pub connection_contracts: Vec<ConnectionContract>,
    pub concepts: Vec<ConceptItem>,
    pub tags: Vec<String>,
    pub source_files: Vec<String>,
    pub source_commit: String,
    pub updated_at: String,
    pub stale: bool,
    pub stale_reasons: Vec<String>,
    pub changed_files: Vec<String>,
    pub missing_files: Vec<String>,
    pub drifted_anchors: Vec<DriftedAnchor>,
    pub auto_markdown: String,
    pub human_markdown: String,
    pub guardrails: Vec<String>,
    pub raw_links: Vec<String>,
    pub outgoing_ids: Vec<String>,
    pub incoming_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AtlasEdge {
    pub source: String,
    pub target: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub contract: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub failure: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub anchor: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnresolvedLink {
    pub from: String,
    pub link: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AtlasStats {
    pub total: usize,
    pub verified: usize,
    pub draft: usize,
    pub flows: usize,
    pub modules: usize,
    pub infra: usize,
    pub schemas: usize,
    pub pipelines: usize,
    pub tables: usize,
    pub concepts: usize,
    pub stale: usize,
    pub guardrails: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AtlasDataset {
    pub generated_at: String,
    pub repo_root: String,
    pub repo_slug: String,
    pub repo_atlas_dir: String,
    pub repo_profile: String,
    pub language: String,
    pub editor_scheme: String,
    pub live_api: bool,
    pub head_commit: String,
    pub stats: AtlasStats,
    pub unresolved_links: Vec<UnresolvedLink>,
    pub nodes: Vec<AtlasNode>,
    pub edges: Vec<AtlasEdge>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildHtmlResult {
    pub output_path: PathBuf,
    pub repo_slug: String,
    pub repo_profile: String,
    pub language: String,
    pub stats: AtlasStats,
    pub unresolved_links: Vec<UnresolvedLink>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SlimNode<'a> {
    id: &'a str,
    slug: &'a str,
    rel_path: &'a str,
    #[serde(rename = "type")]
    note_type: &'a str,
    status: &'a str,
    generated_by: &'a str,
    title: &'a str,
    summary: &'a str,
    layers: &'a [String],
    #[serde(skip_serializing_if = "str::is_empty")]
    provider: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    engine: &'a str,
    #[serde(skip_serializing_if = "is_zero")]
    table_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    schema_graph: Option<&'a SchemaGraph>,
    #[serde(skip_serializing_if = "<[PipelineStage]>::is_empty")]
    pipeline_stages: &'a [PipelineStage],
    #[serde(skip_serializing_if = "<[FlowStep]>::is_empty")]
    flow_steps: &'a [FlowStep],
    #[serde(skip_serializing_if = "<[ConceptItem]>::is_empty")]
    concepts: &'a [ConceptItem],
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    tags: &'a [String],
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    source_files: &'a [String],
    #[serde(skip_serializing_if = "is_false")]
    stale: bool,
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    outgoing_ids: &'a [String],
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    incoming_ids: &'a [String],
    auto_markdown: &'a str,
}

fn is_zero(v: &usize) -> bool {
    *v == 0
}
fn is_false(v: &bool) -> bool {
    !*v
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SlimDataset<'a> {
    repo_root: &'a str,
    repo_slug: &'a str,
    repo_profile: &'a str,
    language: &'a str,
    editor_scheme: &'a str,
    live_api: bool,
    stats: &'a AtlasStats,
    nodes: Vec<SlimNode<'a>>,
    edges: &'a [AtlasEdge],
}

fn extract_summary_line(auto_markdown: &str, fallback_title: &str) -> String {
    static OVERVIEW_RE: OnceLock<Regex> = OnceLock::new();
    static BULLET_RE: OnceLock<Regex> = OnceLock::new();
    let overview_re = OVERVIEW_RE.get_or_init(|| {
        Regex::new(r"(?i)^##\s+(?:System\s+Overview|How\s+It\s+Works|Core\s+Mechanism|Overview|Summary|개요|동작\s*원리|요약)").unwrap()
    });
    let bullet_re = BULLET_RE.get_or_init(|| Regex::new(r"^(?:[-*]|\d+\.)\s+").unwrap());

    let norm = auto_markdown.replace("\r\n", "\n");
    let lines: Vec<&str> = norm.split('\n').collect();

    let collect_first_block = |start_idx: usize| -> String {
        let mut para = Vec::new();
        let mut in_fence = false;
        for &raw in lines.iter().skip(start_idx) {
            let trimmed = raw.trim();
            if trimmed.starts_with("```") {
                in_fence = !in_fence;
                if !para.is_empty() {
                    break;
                }
                continue;
            }
            if in_fence {
                continue;
            }
            if trimmed.is_empty() {
                if !para.is_empty() {
                    break;
                }
                continue;
            }
            if trimmed.starts_with("<!--") {
                continue;
            }
            if trimmed.starts_with('#') || trimmed.starts_with('|') {
                if !para.is_empty() {
                    break;
                }
                continue;
            }
            if bullet_re.is_match(trimmed) {
                if !para.is_empty() {
                    break;
                }
                let clean = bullet_re.replace(trimmed, "").trim().to_string();
                if clean.chars().count() > 8 {
                    return clean;
                }
                continue;
            }
            para.push(trimmed);
        }
        para.join(" ").trim().to_string()
    };

    for (i, line) in lines.iter().enumerate() {
        if overview_re.is_match(line.trim()) {
            let blk = collect_first_block(i + 1);
            if blk.chars().count() > 8 {
                return blk;
            }
        }
    }
    let fb = collect_first_block(0);
    if fb.chars().count() > 8 {
        fb
    } else {
        fallback_title.to_string()
    }
}

pub fn load_atlas_dataset(
    repo_path: &Path,
    overrides: &ContextOverrides,
    provided_ctx: Option<&RepoContext>,
    live_api: bool,
    skip_stale: bool,
    provided_profile: &str,
) -> AtlasDataset {
    let owned_ctx;
    let ctx = match provided_ctx {
        Some(c) => c,
        None => {
            owned_ctx = resolve_repo_context(repo_path, overrides);
            &owned_ctx
        }
    };

    let repo_files = walk_markdown(&ctx.repo_atlas_dir);
    let concept_files = walk_markdown(&ctx.concepts_dir);

    let preloaded_repo_notes: Vec<PreloadedNote> = repo_files
        .iter()
        .filter_map(|p| {
            let raw = fs::read_to_string(p).ok()?;
            let parsed = parse_frontmatter(&raw);
            Some(PreloadedNote {
                note_path: p.clone(),
                data: parsed.data,
                body: parsed.body,
            })
        })
        .collect();

    let mut stale_map = HashMap::new();
    let mut head_commit = String::new();
    if !skip_stale && ctx.repo_root.exists() {
        let report = check_stale(
            &ctx.repo_root,
            overrides,
            Some(ctx),
            Some(&preloaded_repo_notes),
            false,
            true,
            5,
        );
        head_commit = report.head_commit;
        for item in report.stale_notes {
            stale_map.insert(item.relative_path.clone(), item);
        }
    }

    let mut nodes: Vec<AtlasNode> = Vec::new();
    let mut key_to_id: HashMap<String, String> = HashMap::new();

    let mut add_note = |file_path: &Path, data: &FrontmatterData, body: &str, is_concept: bool| {
        let base_name = file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("note")
            .to_string();
        let rel_path = if is_concept {
            format!("concepts/{base_name}.md")
        } else {
            rel_posix(&ctx.repo_atlas_dir, file_path)
        };

        let note_type = data
            .get("vibedebt_type")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                if is_concept {
                    "concept".to_string()
                } else if rel_path.starts_with("flows/") {
                    "flow".to_string()
                } else if rel_path.starts_with("modules/") {
                    "module".to_string()
                } else if rel_path.starts_with("infra/") {
                    "infra".to_string()
                } else if rel_path.starts_with("schemas/") {
                    "schema".to_string()
                } else if rel_path.starts_with("pipelines/") {
                    "pipeline".to_string()
                } else {
                    "architecture".to_string()
                }
            });

        let title = extract_title(body, &base_name);
        let auto_markdown = split_auto_block(body)
            .map(|p| p.auto)
            .unwrap_or_else(|| body.to_string());
        let human_markdown = extract_human_sections(body);
        let guardrails = extract_guardrails(body);
        let raw_links = extract_wikilinks(body);
        let layers = data
            .get("layer")
            .map(|v| v.as_list().into_iter().map(|s| s.to_lowercase()).collect::<Vec<_>>())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                if is_concept {
                    vec!["concept".to_string()]
                } else if matches!(note_type.as_str(), "infra" | "schema" | "pipeline") {
                    vec!["infra".to_string()]
                } else {
                    vec![]
                }
            });

        let source_files = data
            .get("source_files")
            .map(|v| v.as_list())
            .unwrap_or_default();
        let tags = data.get("tags").map(|v| v.as_list()).unwrap_or_default();
        let stale_info = stale_map.get(&rel_path);
        let status = if data.get("status").and_then(|v| v.as_str()) == Some("verified") {
            "verified".to_string()
        } else {
            "draft".to_string()
        };
        let verified_at = data
            .get("verified_at")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let generated_by = data
            .get("generated_by")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("ai")
            .to_string();

        let schema_graph = if note_type == "schema" {
            Some(extract_schema_graph(&auto_markdown))
        } else {
            None
        };
        let pipeline_stages = if note_type == "pipeline" {
            extract_pipeline_stages(&auto_markdown)
        } else {
            vec![]
        };
        let flow_steps = if note_type == "flow" {
            extract_flow_steps(&auto_markdown)
        } else {
            vec![]
        };
        let connection_contracts = extract_connection_contracts(&auto_markdown);
        let concepts = extract_concepts(&auto_markdown);
        let parsed_tc = schema_graph.as_ref().map(|g| g.tables.len()).unwrap_or(0);
        let declared_tc = data
            .get("table_count")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(0);
        let table_count = if parsed_tc > 0 { parsed_tc } else { declared_tc };

        let id = if is_concept {
            format!("concept:{base_name}")
        } else {
            format!("{note_type}:{base_name}")
        };

        let summary = extract_summary_line(&auto_markdown, &title);
        key_to_id.insert(normalize_key(&base_name), id.clone());
        key_to_id.insert(normalize_key(&title), id.clone());
        key_to_id.insert(normalize_key(&rel_path), id.clone());

        nodes.push(AtlasNode {
            id,
            slug: base_name,
            rel_path,
            note_type,
            status,
            verified_at,
            generated_by,
            title,
            summary,
            layers,
            provider: data.get("provider").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            engine: data.get("engine").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            region: data.get("region").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            env: data.get("env").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            trigger: data.get("trigger").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            table_count,
            schema_graph,
            pipeline_stages,
            flow_steps,
            connection_contracts,
            concepts,
            tags,
            source_files,
            source_commit: data.get("source_commit").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            updated_at: data.get("updated_at").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            stale: stale_info.is_some(),
            stale_reasons: stale_info.map(|s| s.reasons.clone()).unwrap_or_default(),
            changed_files: stale_info.map(|s| s.changed_files.clone()).unwrap_or_default(),
            missing_files: stale_info.map(|s| s.missing_files.clone()).unwrap_or_default(),
            drifted_anchors: stale_info.map(|s| s.drifted_anchors.clone()).unwrap_or_default(),
            auto_markdown,
            human_markdown,
            guardrails,
            raw_links,
            outgoing_ids: vec![],
            incoming_ids: vec![],
        });
    };

    for p in &preloaded_repo_notes {
        add_note(&p.note_path, &p.data, &p.body, false);
    }
    for cf in &concept_files {
        if let Ok(raw) = fs::read_to_string(cf) {
            let parsed = parse_frontmatter(&raw);
            add_note(cf, &parsed.data, &parsed.body, true);
        }
    }

    for node in &mut nodes {
        for st in &mut node.flow_steps {
            if !st.target.is_empty() {
                st.target_id = key_to_id
                    .get(&normalize_key(&st.target))
                    .cloned()
                    .unwrap_or_default();
            }
        }
        for cc in &mut node.connection_contracts {
            if !cc.target.is_empty() {
                cc.target_id = key_to_id
                    .get(&normalize_key(&cc.target))
                    .cloned()
                    .unwrap_or_default();
            }
        }
    }

    let mut edge_set = HashSet::new();
    let mut edges = Vec::new();
    let mut unresolved_links = Vec::new();
    let mut incoming_by_id: HashMap<String, Vec<String>> = HashMap::new();

    for node in &mut nodes {
        let mut contract_by_target: HashMap<String, ConnectionContract> = HashMap::new();
        for cc in &node.connection_contracts {
            if !cc.target_id.is_empty() {
                contract_by_target.insert(cc.target_id.clone(), cc.clone());
            }
        }
        for link in &node.raw_links {
            let Some(target_id) = key_to_id.get(&normalize_key(link)).cloned() else {
                unresolved_links.push(UnresolvedLink {
                    from: node.title.clone(),
                    link: link.clone(),
                });
                continue;
            };
            if target_id == node.id {
                continue;
            }
            let edge_key = format!("{}->{}", node.id, target_id);
            if edge_set.insert(edge_key) {
                let cc = contract_by_target.get(&target_id);
                edges.push(AtlasEdge {
                    source: node.id.clone(),
                    target: target_id.clone(),
                    contract: cc.map(|c| c.contract.clone()).unwrap_or_default(),
                    failure: cc.map(|c| c.failure.clone()).unwrap_or_default(),
                    anchor: cc.map(|c| c.anchor.clone()).unwrap_or_default(),
                });
                node.outgoing_ids.push(target_id.clone());
                incoming_by_id
                    .entry(target_id)
                    .or_default()
                    .push(node.id.clone());
            }
        }
    }
    for node in &mut nodes {
        if let Some(inc) = incoming_by_id.remove(&node.id) {
            node.incoming_ids = inc;
        }
    }

    let linked_concepts: HashSet<String> = edges
        .iter()
        .flat_map(|e| [e.source.as_str(), e.target.as_str()])
        .filter(|id| id.starts_with("concept:"))
        .map(|s| s.to_string())
        .collect();

    let filtered_nodes: Vec<AtlasNode> = nodes
        .into_iter()
        .filter(|n| n.note_type != "concept" || linked_concepts.is_empty() || linked_concepts.contains(&n.id))
        .collect();
    let kept_ids: HashSet<String> = filtered_nodes.iter().map(|n| n.id.clone()).collect();
    let filtered_edges: Vec<AtlasEdge> = edges
        .into_iter()
        .filter(|e| kept_ids.contains(&e.source) && kept_ids.contains(&e.target))
        .collect();

    let valid_profile = |p: &str| matches!(p, "frontend" | "backend" | "fullstack" | "library");
    let explicit_profile = preloaded_repo_notes
        .iter()
        .find(|p| {
            p.data.get("vibedebt_type").and_then(|v| v.as_str()) == Some("architecture")
                || p.note_path.file_name().and_then(|s| s.to_str()) == Some("00-Architecture.md")
        })
        .and_then(|p| p.data.get("repo_profile").and_then(|v| v.as_str()))
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();

    let mut repo_profile = if valid_profile(&explicit_profile) {
        explicit_profile
    } else if valid_profile(provided_profile) {
        provided_profile.to_string()
    } else {
        String::new()
    };

    if repo_profile.is_empty() && !skip_stale && ctx.repo_root.exists() {
        let mut detected = detect_repo_profile(&ctx.repo_root, None);
        let has_real_schema = filtered_nodes
            .iter()
            .any(|n| n.note_type == "schema" && n.table_count > 0);
        let has_be_node = filtered_nodes
            .iter()
            .any(|n| n.note_type != "architecture" && n.layers.iter().any(|l| l == "be"));
        if detected == "frontend" && has_real_schema && has_be_node {
            detected = "fullstack".to_string();
        }
        repo_profile = detected;
    }

    if repo_profile.is_empty() {
        let non_arch: Vec<&AtlasNode> = filtered_nodes
            .iter()
            .filter(|n| n.note_type != "architecture")
            .collect();
        let has_fe = non_arch.iter().any(|n| n.layers.iter().any(|l| l == "fe"));
        let has_be = non_arch
            .iter()
            .any(|n| n.layers.iter().any(|l| l == "be") || (n.note_type == "schema" && n.table_count > 0));
        repo_profile = match (has_fe, has_be) {
            (true, true) => "fullstack".to_string(),
            (true, false) => "frontend".to_string(),
            (false, true) => "backend".to_string(),
            _ => "fullstack".to_string(),
        };
    }

    let stats = AtlasStats {
        total: filtered_nodes.len(),
        verified: filtered_nodes.iter().filter(|n| n.status == "verified").count(),
        draft: filtered_nodes.iter().filter(|n| n.status != "verified").count(),
        flows: filtered_nodes.iter().filter(|n| n.note_type == "flow").count(),
        modules: filtered_nodes.iter().filter(|n| n.note_type == "module").count(),
        infra: filtered_nodes.iter().filter(|n| n.note_type == "infra").count(),
        schemas: filtered_nodes.iter().filter(|n| n.note_type == "schema").count(),
        pipelines: filtered_nodes.iter().filter(|n| n.note_type == "pipeline").count(),
        tables: filtered_nodes.iter().map(|n| n.table_count).sum(),
        concepts: filtered_nodes.iter().filter(|n| n.note_type == "concept").count(),
        stale: filtered_nodes.iter().filter(|n| n.stale).count(),
        guardrails: filtered_nodes.iter().map(|n| n.guardrails.len()).sum(),
    };

    AtlasDataset {
        generated_at: Utc::now().to_rfc3339(),
        repo_root: ctx.repo_root.to_string_lossy().to_string(),
        repo_slug: ctx.repo_slug.clone(),
        repo_atlas_dir: ctx.repo_atlas_dir.to_string_lossy().to_string(),
        repo_profile,
        language: ctx.language.clone(),
        editor_scheme: ctx.editor_scheme.clone(),
        live_api,
        head_commit,
        stats,
        unresolved_links,
        nodes: filtered_nodes,
        edges: filtered_edges,
    }
}

pub fn render_atlas_html(dataset: &AtlasDataset) -> String {
    let slim = SlimDataset {
        repo_root: &dataset.repo_root,
        repo_slug: &dataset.repo_slug,
        repo_profile: &dataset.repo_profile,
        language: &dataset.language,
        editor_scheme: &dataset.editor_scheme,
        live_api: dataset.live_api,
        stats: &dataset.stats,
        nodes: dataset
            .nodes
            .iter()
            .map(|n| SlimNode {
                id: &n.id,
                slug: &n.slug,
                rel_path: &n.rel_path,
                note_type: &n.note_type,
                status: &n.status,
                generated_by: &n.generated_by,
                title: &n.title,
                summary: &n.summary,
                layers: &n.layers,
                provider: &n.provider,
                engine: &n.engine,
                table_count: n.table_count,
                schema_graph: n.schema_graph.as_ref(),
                pipeline_stages: &n.pipeline_stages,
                flow_steps: &n.flow_steps,
                concepts: &n.concepts,
                tags: &n.tags,
                source_files: &n.source_files,
                stale: n.stale,
                outgoing_ids: &n.outgoing_ids,
                incoming_ids: &n.incoming_ids,
                auto_markdown: &n.auto_markdown,
            })
            .collect(),
        edges: &dataset.edges,
    };

    let safe_json = escape_json_for_script(&slim);
    let slug_label = if dataset.repo_slug.is_empty() {
        "atlas"
    } else {
        &dataset.repo_slug
    };
    let title_text = format!("{slug_label} — vibedebt").replace('<', "&lt;");
    let initial_lang = if dataset.language == "ko" { "ko" } else { "en" };
    let lang_upper = initial_lang.to_uppercase();
    let placeholder = if initial_lang == "ko" {
        "기능, 파일명, 키워드 검색..."
    } else {
        "Search flows, files, keywords..."
    };
    let css = compact_css();
    let js = compact_js();

    format!(
        r#"<!DOCTYPE html>
<html lang="{initial_lang}" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<meta name="description" content="Zero-footprint interactive ontology graph and read-only architecture atlas generated by vibedebt." />
<title>{title_text}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230e0f12'/%3E%3Ccircle cx='10' cy='16' r='3.5' fill='%23f4f4f5'/%3E%3Ccircle cx='22' cy='16' r='3.5' fill='none' stroke='%23f4f4f5' stroke-width='2'/%3E%3Cline x1='13.5' y1='16' x2='18.5' y2='16' stroke='%23f4f4f5' stroke-width='1.8'/%3E%3C/svg%3E" />
<style>{css}</style>
</head>
<body>
<div class="app">
  <header class="topbar" id="topbar">
    <div class="tb-l">
      <div class="nav-hist"><button class="hist-btn" id="histBackBtn" title="Back (Alt+←)" disabled></button><button class="hist-btn" id="histFwdBtn" title="Forward (Alt+→)" disabled></button></div>
      <div class="brand"><span>vibedebt</span><span class="brand-sep">/</span></div>
      <nav class="crumb-bar" id="crumbBar" aria-label="Breadcrumb"></nav>
    </div>
    <div class="tb-c">
      <div class="seg" role="tablist">
        <button class="seg-btn active" data-view="ontology" id="tabGraph">Ontology <span class="kbd">1</span></button>
        <button class="seg-btn" data-view="flow" id="tabFlow">Flow <span class="kbd">2</span></button>
        <button class="seg-btn" data-view="list" id="tabList">List <span class="kbd">3</span></button>
        <button class="seg-btn" data-view="docs" id="tabDocs">Docs <span class="kbd">␣</span></button>
      </div>
    </div>
    <div class="tb-r">
      <span class="live-pill" id="livePill" style="display:none"><span class="live-dot"></span><span>Live</span></span>
      <button class="tb-btn cmd-btn" id="cmdBtn"><span style="display:inline-flex;align-items:center;gap:6px"><span id="cmdIcon"></span><span id="cmdLabel">{placeholder}</span></span><span class="kbd">⌘K</span></button>
      <button class="tb-btn" id="langBtn">{lang_upper}</button>
      <button class="tb-btn" id="toggleInspBtn" title="Toggle reading pane (⌘B / ])"></button>
    </div>
  </header>
  <div class="stale-banner hidden" id="staleBanner">
    <div class="stale-banner-l"><span id="bannerIcon"></span><span id="staleBannerText"></span></div>
    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0"><button class="banner-btn" id="openDeskFromBanner"></button><button class="banner-x" id="dismissBanner">×</button></div>
  </div>
  <div class="workspace">
    <main class="center-stage" id="centerStage"></main>
    <div class="splitter" id="splitter"></div>
    <aside class="inspector" id="inspector" aria-label="Read-only Architecture Reader"></aside>
  </div>
  <footer class="statusbar"><div id="statusHints" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div><div id="statusStats" style="font-family:var(--font-mono);white-space:nowrap"></div></footer>
</div>
<div class="cmd-backdrop" id="cmdBackdrop">
  <div class="cmd-modal" role="dialog" aria-modal="true">
    <input class="cmd-in" id="cmdInput" placeholder="{placeholder}" autocomplete="off" />
    <div class="cmd-list" id="cmdList"></div>
    <div class="cmd-foot"><span>↑↓ · Enter · Esc</span><span id="cmdCount"></span></div>
  </div>
</div>
<div class="code-backdrop" id="codeBackdrop">
  <div class="code-modal" role="dialog" aria-modal="true" aria-label="Source Code Preview">
    <div class="code-modal-hdr">
      <div class="code-modal-title"><span id="codeModalPath"></span><span class="code-modal-meta" id="codeModalMeta"></span></div>
      <div class="code-modal-actions">
        <button class="tb-btn" id="codeModalFull" style="display:none"></button>
        <button class="tb-btn" id="codeModalCopy"></button>
        <a class="tb-btn" id="codeModalIde" style="text-decoration:none"></a>
        <button class="tb-btn" id="codeModalClose">Esc</button>
      </div>
    </div>
    <div class="code-modal-body" id="codeModalBody"></div>
  </div>
</div>
<script id="atlas-data" type="application/json">{safe_json}</script>
<script>
{js}
</script>
</body>
</html>"#
    )
}

pub fn build_atlas_html(
    repo_path: &Path,
    overrides: &ContextOverrides,
    provided_ctx: Option<&RepoContext>,
    output_path: Option<&Path>,
    skip_stale: bool,
    provided_profile: &str,
) -> Result<BuildHtmlResult, String> {
    let dataset = load_atlas_dataset(
        repo_path,
        overrides,
        provided_ctx,
        false,
        skip_stale,
        provided_profile,
    );
    let html = render_atlas_html(&dataset);
    let out_path = match output_path {
        Some(p) => crate::config::resolve_path(p),
        None => PathBuf::from(&dataset.repo_atlas_dir).join("atlas.html"),
    };
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&out_path, html).map_err(|e| e.to_string())?;

    Ok(BuildHtmlResult {
        output_path: out_path,
        repo_slug: dataset.repo_slug,
        repo_profile: dataset.repo_profile,
        language: dataset.language,
        stats: dataset.stats,
        unresolved_links: dataset.unresolved_links,
    })
}
