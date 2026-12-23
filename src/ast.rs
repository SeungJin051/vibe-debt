//! Native multi-language tree-sitter AST extractor.
//! Supports TypeScript/TSX, JavaScript/JSX, Python, Go, Rust, and Java natively via
//! tree-sitter grammars, with lightweight deterministic fallbacks for Kotlin/Ruby/PHP/Vue/Svelte.

use regex::Regex;
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::OnceLock;
use tree_sitter::{Language, Node, Parser};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeSymbol {
    pub name: String,
    pub kind: String,
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RouteInfo {
    pub method: String,
    pub path: String,
    pub file: String,
    pub line: usize,
    #[serde(default)]
    pub cluster_slug: String,
}

#[derive(Debug, Clone, Default)]
pub struct FileAstFacts {
    pub symbols: Vec<CodeSymbol>,
    pub imports: Vec<String>,
    pub routes: Vec<RouteInfo>,
    pub package_name: String,
    pub used_tree_sitter: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AstLang {
    TypeScript,
    Tsx,
    JavaScript,
    Python,
    Go,
    Rust,
    Java,
}

pub fn detect_ast_lang(rel_path: &str) -> Option<AstLang> {
    let ext = Path::new(rel_path)
        .extension()
        .and_then(|e| e.to_str())?
        .to_lowercase();
    match ext.as_str() {
        "ts" | "mts" | "cts" => Some(AstLang::TypeScript),
        "tsx" => Some(AstLang::Tsx),
        "js" | "jsx" | "mjs" | "cjs" => Some(AstLang::JavaScript),
        "py" => Some(AstLang::Python),
        "go" => Some(AstLang::Go),
        "rs" => Some(AstLang::Rust),
        "java" => Some(AstLang::Java),
        _ => None,
    }
}

fn ts_language(lang: AstLang) -> Language {
    match lang {
        AstLang::TypeScript => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
        AstLang::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
        AstLang::JavaScript => tree_sitter_javascript::LANGUAGE.into(),
        AstLang::Python => tree_sitter_python::LANGUAGE.into(),
        AstLang::Go => tree_sitter_go::LANGUAGE.into(),
        AstLang::Rust => tree_sitter_rust::LANGUAGE.into(),
        AstLang::Java => tree_sitter_java::LANGUAGE.into(),
    }
}

fn node_text<'a>(node: Node<'a>, src: &'a [u8]) -> &'a str {
    node.utf8_text(src).unwrap_or("")
}

fn unquote_literal(raw: &str) -> String {
    let t = raw.trim();
    if t.len() >= 2
        && ((t.starts_with('"') && t.ends_with('"'))
            || (t.starts_with('\'') && t.ends_with('\''))
            || (t.starts_with('`') && t.ends_with('`')))
    {
        return t[1..t.len() - 1].to_string();
    }
    t.to_string()
}

fn first_string_arg(args_node: Node, src: &[u8]) -> Option<String> {
    let mut cursor = args_node.walk();
    if let Some(child) = args_node.named_children(&mut cursor).next() {
        let kind = child.kind();
        if matches!(
            kind,
            "string"
                | "string_literal"
                | "interpreted_string_literal"
                | "raw_string_literal"
                | "template_string"
        ) {
            return Some(unquote_literal(node_text(child, src)));
        }
    }
    None
}

fn push_symbol(symbols: &mut Vec<CodeSymbol>, name: &str, kind: &str, rel: &str, line: usize) {
    if symbols.len() >= 20 {
        return;
    }
    let clean = name.trim();
    if clean.is_empty() {
        return;
    }
    if symbols.iter().any(|s| s.name == clean && s.line == line) {
        return;
    }
    symbols.push(CodeSymbol {
        name: clean.to_string(),
        kind: kind.to_string(),
        file: rel.to_string(),
        line,
    });
}

fn join_route_path(prefix: &str, sub: &str) -> String {
    let p = prefix.trim().trim_matches('/');
    let s = sub.trim().trim_matches('/');
    match (p.is_empty(), s.is_empty()) {
        (true, true) => "/".to_string(),
        (false, true) => format!("/{p}"),
        (true, false) => format!("/{s}"),
        (false, false) => format!("/{p}/{s}"),
    }
}

fn walk_js_ts(
    root: Node,
    src: &[u8],
    rel: &str,
    symbols: &mut Vec<CodeSymbol>,
    imports: &mut BTreeSet<String>,
    routes: &mut Vec<RouteInfo>,
) {
    static NEST_CTRL_RE: OnceLock<Regex> = OnceLock::new();
    static NEST_METHOD_RE: OnceLock<Regex> = OnceLock::new();
    let nest_ctrl_re = NEST_CTRL_RE.get_or_init(|| {
        Regex::new(r#"@Controller\s*\(\s*(?:['"]([^'"]*)['"]|\{[^}]*path\s*:\s*['"]([^'"]*)['"])?"#).unwrap()
    });
    let nest_method_re = NEST_METHOD_RE.get_or_init(|| {
        Regex::new(r#"@(Get|Post|Put|Patch|Delete|All)\s*\(\s*(?:['"]([^'"]*)['"])?\s*\)"#).unwrap()
    });

    // Track (node, in_export, controller_prefix)
    let mut stack = vec![(root, false, String::new())];
    while let Some((node, in_export, ctrl_prefix)) = stack.pop() {
        let kind = node.kind();
        let line = node.start_position().row + 1;
        let mut next_ctrl_prefix = ctrl_prefix.clone();

        match kind {
            "import_statement" => {
                if let Some(s) = node.child_by_field_name("source") {
                    let spec = unquote_literal(node_text(s, src));
                    if !spec.is_empty() {
                        imports.insert(spec);
                    }
                }
            }
            "export_statement" => {
                if let Some(s) = node.child_by_field_name("source") {
                    let spec = unquote_literal(node_text(s, src));
                    if !spec.is_empty() {
                        imports.insert(spec);
                    }
                }
                // Check NestJS @Controller decorator attached directly to export_statement
                let mut cursor = node.walk();
                let children: Vec<Node> = node.named_children(&mut cursor).collect();
                for ch in &children {
                    if ch.kind() == "decorator" {
                        let dtxt = node_text(*ch, src);
                        if let Some(caps) = nest_ctrl_re.captures(dtxt) {
                            next_ctrl_prefix = caps
                                .get(1)
                                .or_else(|| caps.get(2))
                                .map(|m| m.as_str().to_string())
                                .unwrap_or_default();
                        }
                    }
                }
                for ch in children.into_iter().rev() {
                    stack.push((ch, true, next_ctrl_prefix.clone()));
                }
                continue;
            }
            "function_declaration" | "generator_function_declaration" => {
                if in_export || node.parent().map(|p| p.kind()) == Some("program") {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "function", rel, line);
                    }
                }
            }
            "class_declaration" | "abstract_class_declaration" => {
                if in_export || node.parent().map(|p| p.kind()) == Some("program") {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "class", rel, line);
                    }
                }
                // Also inspect decorators attached to class_declaration itself
                let mut cursor = node.walk();
                for ch in node.named_children(&mut cursor) {
                    if ch.kind() == "decorator" {
                        let dtxt = node_text(ch, src);
                        if let Some(caps) = nest_ctrl_re.captures(dtxt) {
                            next_ctrl_prefix = caps
                                .get(1)
                                .or_else(|| caps.get(2))
                                .map(|m| m.as_str().to_string())
                                .unwrap_or_default();
                        }
                    }
                }
            }
            "decorator" => {
                let dtxt = node_text(node, src);
                if let Some(caps) = nest_method_re.captures(dtxt) {
                    if routes.len() < 24 {
                        let sub = caps.get(2).map(|m| m.as_str()).unwrap_or("");
                        let full_path = join_route_path(&ctrl_prefix, sub);
                        routes.push(RouteInfo {
                            method: caps[1].to_uppercase(),
                            path: full_path,
                            file: rel.to_string(),
                            line,
                            cluster_slug: String::new(),
                        });
                    }
                }
            }
            "interface_declaration" => {
                if in_export {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "interface", rel, line);
                    }
                }
            }
            "type_alias_declaration" => {
                if in_export {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "type", rel, line);
                    }
                }
            }
            "enum_declaration" => {
                if in_export {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "enum", rel, line);
                    }
                }
            }
            "lexical_declaration" | "variable_declaration" => {
                if in_export {
                    let mut cursor = node.walk();
                    for ch in node.named_children(&mut cursor) {
                        if ch.kind() == "variable_declarator" {
                            if let Some(name_node) = ch.child_by_field_name("name") {
                                if name_node.kind() == "identifier" {
                                    push_symbol(
                                        symbols,
                                        node_text(name_node, src),
                                        "const",
                                        rel,
                                        ch.start_position().row + 1,
                                    );
                                }
                            }
                        }
                    }
                }
            }
            "call_expression" => {
                if let (Some(func), Some(args)) = (
                    node.child_by_field_name("function"),
                    node.child_by_field_name("arguments"),
                ) {
                    let fn_text = node_text(func, src);
                    if fn_text == "require" || func.kind() == "import" {
                        if let Some(spec) = first_string_arg(args, src) {
                            if !spec.is_empty() {
                                imports.insert(spec);
                            }
                        }
                    } else if func.kind() == "member_expression" {
                        if let Some(prop) = func.child_by_field_name("property") {
                            let m = node_text(prop, src).to_lowercase();
                            if matches!(m.as_str(), "get" | "post" | "put" | "patch" | "delete" | "all")
                            {
                                if let Some(path_arg) = first_string_arg(args, src) {
                                    if path_arg.starts_with('/') && routes.len() < 24 {
                                        routes.push(RouteInfo {
                                            method: m.to_uppercase(),
                                            path: path_arg,
                                            file: rel.to_string(),
                                            line,
                                            cluster_slug: String::new(),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        let mut cursor = node.walk();
        let children: Vec<Node> = node.named_children(&mut cursor).collect();
        for ch in children.into_iter().rev() {
            stack.push((ch, false, next_ctrl_prefix.clone()));
        }
    }
}

fn walk_python(
    root: Node,
    src: &[u8],
    rel: &str,
    symbols: &mut Vec<CodeSymbol>,
    imports: &mut BTreeSet<String>,
    routes: &mut Vec<RouteInfo>,
) {
    let mut cursor = root.walk();
    for node in root.named_children(&mut cursor) {
        let kind = node.kind();
        let line = node.start_position().row + 1;
        match kind {
            "import_statement" => {
                let mut c = node.walk();
                for ch in node.named_children(&mut c) {
                    let txt = node_text(ch, src);
                    if let Some(mod_name) = txt.split_whitespace().next() {
                        if !mod_name.is_empty() {
                            imports.insert(mod_name.to_string());
                        }
                    }
                }
            }
            "import_from_statement" => {
                if let Some(m) = node.child_by_field_name("module_name") {
                    let spec = node_text(m, src).trim().to_string();
                    if !spec.is_empty() {
                        imports.insert(spec);
                    }
                }
            }
            "function_definition" => {
                if let Some(name_node) = node.child_by_field_name("name") {
                    let name = node_text(name_node, src);
                    if !name.starts_with('_') {
                        push_symbol(symbols, name, "def", rel, line);
                    }
                }
            }
            "class_definition" => {
                if let Some(name_node) = node.child_by_field_name("name") {
                    let name = node_text(name_node, src);
                    if !name.starts_with('_') {
                        push_symbol(symbols, name, "class", rel, line);
                    }
                }
            }
            "decorated_definition" => {
                let mut c = node.walk();
                for ch in node.named_children(&mut c) {
                    if ch.kind() == "decorator" {
                        let dec_txt = node_text(ch, src);
                        static PY_ROUTE_RE: OnceLock<Regex> = OnceLock::new();
                        let re = PY_ROUTE_RE.get_or_init(|| {
                            Regex::new(r#"(?i)\.(get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"]"#)
                                .unwrap()
                        });
                        if let Some(caps) = re.captures(dec_txt) {
                            let path_str = caps[2].to_string();
                            if path_str.starts_with('/') && routes.len() < 16 {
                                let method = caps[1].to_uppercase();
                                routes.push(RouteInfo {
                                    method: if method == "ROUTE" { "ANY".to_string() } else { method },
                                    path: path_str,
                                    file: rel.to_string(),
                                    line: ch.start_position().row + 1,
                                    cluster_slug: String::new(),
                                });
                            }
                        }
                    } else if ch.kind() == "function_definition" || ch.kind() == "class_definition" {
                        if let Some(name_node) = ch.child_by_field_name("name") {
                            let name = node_text(name_node, src);
                            if !name.starts_with('_') {
                                let k = if ch.kind() == "class_definition" { "class" } else { "def" };
                                push_symbol(symbols, name, k, rel, ch.start_position().row + 1);
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

fn walk_go(
    root: Node,
    src: &[u8],
    rel: &str,
    symbols: &mut Vec<CodeSymbol>,
    imports: &mut BTreeSet<String>,
    routes: &mut Vec<RouteInfo>,
) {
    let mut stack = vec![root];
    while let Some(node) = stack.pop() {
        let kind = node.kind();
        let line = node.start_position().row + 1;
        match kind {
            "import_spec" => {
                if let Some(p) = node.child_by_field_name("path") {
                    let spec = unquote_literal(node_text(p, src));
                    if !spec.is_empty() {
                        imports.insert(spec);
                    }
                }
            }
            "function_declaration" | "method_declaration" => {
                if let Some(name_node) = node.child_by_field_name("name") {
                    let name = node_text(name_node, src);
                    if name.chars().next().map(|c| c.is_ascii_uppercase()).unwrap_or(false) {
                        push_symbol(symbols, name, "func", rel, line);
                    }
                }
            }
            "type_spec" => {
                if let Some(name_node) = node.child_by_field_name("name") {
                    let name = node_text(name_node, src);
                    if name.chars().next().map(|c| c.is_ascii_uppercase()).unwrap_or(false) {
                        let t_kind = node
                            .child_by_field_name("type")
                            .map(|t| match t.kind() {
                                "struct_type" => "struct",
                                "interface_type" => "interface",
                                _ => "type",
                            })
                            .unwrap_or("type");
                        push_symbol(symbols, name, t_kind, rel, line);
                    }
                }
            }
            "call_expression" => {
                if let (Some(func), Some(args)) = (
                    node.child_by_field_name("function"),
                    node.child_by_field_name("arguments"),
                ) {
                    if func.kind() == "selector_expression" {
                        if let Some(field) = func.child_by_field_name("field") {
                            let m = node_text(field, src);
                            let ml = m.to_lowercase();
                            if matches!(
                                ml.as_str(),
                                "get" | "post" | "put" | "patch" | "delete" | "handlefunc" | "handle"
                            ) {
                                if let Some(path_arg) = first_string_arg(args, src) {
                                    if path_arg.starts_with('/') && routes.len() < 16 {
                                        let method = if ml.starts_with("handle") {
                                            "ANY".to_string()
                                        } else {
                                            ml.to_uppercase()
                                        };
                                        routes.push(RouteInfo {
                                            method,
                                            path: path_arg,
                                            file: rel.to_string(),
                                            line,
                                            cluster_slug: String::new(),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        let mut cursor = node.walk();
        let children: Vec<Node> = node.named_children(&mut cursor).collect();
        for ch in children.into_iter().rev() {
            stack.push(ch);
        }
    }
}

fn has_rust_pub_visibility(node: Node) -> bool {
    let mut c = node.walk();
    for ch in node.named_children(&mut c) {
        if ch.kind() == "visibility_modifier" {
            return true;
        }
    }
    false
}

fn walk_rust(
    root: Node,
    src: &[u8],
    rel: &str,
    symbols: &mut Vec<CodeSymbol>,
    imports: &mut BTreeSet<String>,
    routes: &mut Vec<RouteInfo>,
) {
    let mut stack = vec![root];
    while let Some(node) = stack.pop() {
        let kind = node.kind();
        let line = node.start_position().row + 1;
        match kind {
            "use_declaration" => {
                let raw = node_text(node, src)
                    .trim_start_matches("pub")
                    .trim()
                    .trim_start_matches("use")
                    .trim()
                    .trim_end_matches(';')
                    .trim();
                if !raw.is_empty() {
                    let base = raw.split('{').next().unwrap_or(raw).trim_end_matches("::");
                    if !base.is_empty() {
                        imports.insert(base.to_string());
                    }
                }
            }
            "function_item" => {
                if has_rust_pub_visibility(node) {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "fn", rel, line);
                    }
                }
            }
            "struct_item" | "enum_item" | "trait_item" | "type_item" => {
                if has_rust_pub_visibility(node) {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        let k = kind.trim_end_matches("_item");
                        push_symbol(symbols, node_text(name_node, src), k, rel, line);
                    }
                }
            }
            "attribute_item" => {
                let txt = node_text(node, src);
                static RS_ATTR_ROUTE: OnceLock<Regex> = OnceLock::new();
                let re = RS_ATTR_ROUTE.get_or_init(|| {
                    Regex::new(r#"(?i)#\[\s*(get|post|put|patch|delete)\s*\(\s*"([^"]+)""#).unwrap()
                });
                if let Some(caps) = re.captures(txt) {
                    if caps[2].starts_with('/') && routes.len() < 16 {
                        routes.push(RouteInfo {
                            method: caps[1].to_uppercase(),
                            path: caps[2].to_string(),
                            file: rel.to_string(),
                            line,
                            cluster_slug: String::new(),
                        });
                    }
                }
            }
            "call_expression" => {
                if let (Some(func), Some(args)) = (
                    node.child_by_field_name("function"),
                    node.child_by_field_name("arguments"),
                ) {
                    if func.kind() == "field_expression" {
                        if let Some(field) = func.child_by_field_name("field") {
                            if node_text(field, src) == "route" {
                                if let Some(path_arg) = first_string_arg(args, src) {
                                    if path_arg.starts_with('/') && routes.len() < 16 {
                                        let args_txt = node_text(args, src).to_lowercase();
                                        let method = if args_txt.contains("post(") {
                                            "POST"
                                        } else if args_txt.contains("put(") {
                                            "PUT"
                                        } else if args_txt.contains("delete(") {
                                            "DELETE"
                                        } else if args_txt.contains("patch(") {
                                            "PATCH"
                                        } else {
                                            "GET"
                                        };
                                        routes.push(RouteInfo {
                                            method: method.to_string(),
                                            path: path_arg,
                                            file: rel.to_string(),
                                            line,
                                            cluster_slug: String::new(),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        let mut cursor = node.walk();
        let children: Vec<Node> = node.named_children(&mut cursor).collect();
        for ch in children.into_iter().rev() {
            stack.push(ch);
        }
    }
}

fn walk_java(
    root: Node,
    src: &[u8],
    rel: &str,
    symbols: &mut Vec<CodeSymbol>,
    imports: &mut BTreeSet<String>,
    routes: &mut Vec<RouteInfo>,
    package_name: &mut String,
) {
    static JAVA_REQ_MAP: OnceLock<Regex> = OnceLock::new();
    static JAVA_METHOD_MAP: OnceLock<Regex> = OnceLock::new();
    let req_re = JAVA_REQ_MAP.get_or_init(|| {
        Regex::new(r#"@RequestMapping\s*\([^)]*"([^"]+)""#).unwrap()
    });
    let method_re = JAVA_METHOD_MAP.get_or_init(|| {
        Regex::new(r#"@(Get|Post|Put|Patch|Delete|Request)Mapping(?:\s*\((?:[^)]*"([^"]+)")?[^)]*\))?"#).unwrap()
    });

    // Track (node, class_route_prefix)
    let mut stack = vec![(root, String::new())];
    while let Some((node, class_prefix)) = stack.pop() {
        let kind = node.kind();
        let line = node.start_position().row + 1;
        let mut next_prefix = class_prefix.clone();

        match kind {
            "package_declaration" => {
                let raw = node_text(node, src)
                    .trim_start_matches("package")
                    .trim()
                    .trim_end_matches(';')
                    .trim();
                if !raw.is_empty() {
                    *package_name = raw.to_string();
                }
            }
            "import_declaration" => {
                let raw = node_text(node, src)
                    .trim_start_matches("import")
                    .trim()
                    .trim_start_matches("static")
                    .trim()
                    .trim_end_matches(';')
                    .trim();
                if !raw.is_empty() {
                    imports.insert(raw.to_string());
                }
            }
            "class_declaration" | "interface_declaration" | "enum_declaration" | "record_declaration" => {
                if let Some(name_node) = node.child_by_field_name("name") {
                    let k = kind.trim_end_matches("_declaration");
                    push_symbol(symbols, node_text(name_node, src), k, rel, line);
                }
                // Check class-level @RequestMapping("/api/v1/...") in modifiers
                let mut c = node.walk();
                for ch in node.named_children(&mut c) {
                    if ch.kind() == "modifiers" {
                        let mtxt = node_text(ch, src);
                        if let Some(caps) = req_re.captures(mtxt) {
                            next_prefix = caps[1].to_string();
                        }
                    }
                }
            }
            "method_declaration" => {
                let txt = node_text(node, src);
                if txt.trim_start().starts_with("public ") || txt.contains("\npublic ") {
                    if let Some(name_node) = node.child_by_field_name("name") {
                        push_symbol(symbols, node_text(name_node, src), "method", rel, line);
                    }
                }
                // Inspect method-level Spring mapping annotations
                let mut c = node.walk();
                for ch in node.named_children(&mut c) {
                    if ch.kind() == "modifiers" {
                        let mut mc = ch.walk();
                        for ann in ch.named_children(&mut mc) {
                            if ann.kind() == "annotation" || ann.kind() == "marker_annotation" {
                                let atxt = node_text(ann, src);
                                if let Some(caps) = method_re.captures(atxt) {
                                    let sub = caps.get(2).map(|m| m.as_str()).unwrap_or("");
                                    if (!sub.is_empty() || !class_prefix.is_empty()) && routes.len() < 24 {
                                        let m = caps[1].to_uppercase();
                                        routes.push(RouteInfo {
                                            method: if m == "REQUEST" { "ANY".to_string() } else { m },
                                            path: join_route_path(&class_prefix, sub),
                                            file: rel.to_string(),
                                            line: ann.start_position().row + 1,
                                            cluster_slug: String::new(),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        let mut cursor = node.walk();
        let children: Vec<Node> = node.named_children(&mut cursor).collect();
        for ch in children.into_iter().rev() {
            stack.push((ch, next_prefix.clone()));
        }
    }
}

fn fallback_extract(rel: &str, content: &str) -> FileAstFacts {
    let ext = Path::new(rel)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mut facts = FileAstFacts::default();
    let mut imports = BTreeSet::new();

    static KT_RE: OnceLock<Regex> = OnceLock::new();
    static KT_PKG_RE: OnceLock<Regex> = OnceLock::new();
    static KT_IMP_RE: OnceLock<Regex> = OnceLock::new();
    static RB_RE: OnceLock<Regex> = OnceLock::new();
    static PHP_RE: OnceLock<Regex> = OnceLock::new();
    static IMP_RE: OnceLock<Regex> = OnceLock::new();

    let kt_re = KT_RE.get_or_init(|| {
        Regex::new(r"^\s*(?:public|open|data|sealed|abstract)?\s*(class|interface|object|enum)\s+([A-Za-z_][A-Za-z0-9_]*)").unwrap()
    });
    let kt_pkg_re = KT_PKG_RE.get_or_init(|| Regex::new(r"^\s*package\s+([A-Za-z0-9_.]+)").unwrap());
    let kt_imp_re = KT_IMP_RE.get_or_init(|| Regex::new(r"^\s*import\s+([A-Za-z0-9_.*]+)").unwrap());
    let rb_re = RB_RE.get_or_init(|| {
        Regex::new(r"^\s*(class|module|def)\s+([A-Za-z_][A-Za-z0-9_:!?]*)").unwrap()
    });
    let php_re = PHP_RE.get_or_init(|| {
        Regex::new(r"^\s*(?:final\s+|abstract\s+)?(class|interface|trait)\s+([A-Za-z_][A-Za-z0-9_]*)").unwrap()
    });
    let imp_re = IMP_RE.get_or_init(|| {
        Regex::new(r#"(?:import\s+[^'"]*['"]([^'"]+)['"]|require(?:_relative)?\s*\(?['"]([^'"]+)['"]|use\s+([A-Za-z0-9_\\]+);)"#).unwrap()
    });

    for (i, line) in content.lines().enumerate() {
        let ln = i + 1;
        match ext.as_str() {
            "kt" => {
                if facts.package_name.is_empty() {
                    if let Some(p) = kt_pkg_re.captures(line) {
                        facts.package_name = p[1].to_string();
                    }
                }
                if let Some(im) = kt_imp_re.captures(line) {
                    imports.insert(im[1].to_string());
                }
                if let Some(c) = kt_re.captures(line) {
                    push_symbol(&mut facts.symbols, &c[2], &c[1], rel, ln);
                }
            }
            "rb" => {
                if let Some(c) = rb_re.captures(line) {
                    if !c[2].starts_with('_') {
                        push_symbol(&mut facts.symbols, &c[2], &c[1], rel, ln);
                    }
                }
            }
            "php" => {
                if let Some(c) = php_re.captures(line) {
                    push_symbol(&mut facts.symbols, &c[2], &c[1], rel, ln);
                }
            }
            _ => {}
        }
        for c in imp_re.captures_iter(line) {
            if let Some(m) = c.get(1).or_else(|| c.get(2)).or_else(|| c.get(3)) {
                imports.insert(m.as_str().to_string());
            }
        }
    }

    facts.imports = imports.into_iter().collect();
    facts
}

/// Parse a source file with native tree-sitter AST (when supported) and return
/// exact symbols (with 1-based line numbers), imports, package name, and HTTP routes.
pub fn analyze_source_file(rel: &str, content: &str) -> FileAstFacts {
    let Some(lang) = detect_ast_lang(rel) else {
        return fallback_extract(rel, content);
    };

    let mut parser = Parser::new();
    if parser.set_language(&ts_language(lang)).is_err() {
        return fallback_extract(rel, content);
    }
    let Some(tree) = parser.parse(content, None) else {
        return fallback_extract(rel, content);
    };

    let root = tree.root_node();
    let src = content.as_bytes();
    let mut symbols = Vec::new();
    let mut imports = BTreeSet::new();
    let mut routes = Vec::new();
    let mut package_name = String::new();

    match lang {
        AstLang::TypeScript | AstLang::Tsx | AstLang::JavaScript => {
            walk_js_ts(root, src, rel, &mut symbols, &mut imports, &mut routes);
        }
        AstLang::Python => walk_python(root, src, rel, &mut symbols, &mut imports, &mut routes),
        AstLang::Go => walk_go(root, src, rel, &mut symbols, &mut imports, &mut routes),
        AstLang::Rust => walk_rust(root, src, rel, &mut symbols, &mut imports, &mut routes),
        AstLang::Java => walk_java(root, src, rel, &mut symbols, &mut imports, &mut routes, &mut package_name),
    }

    FileAstFacts {
        symbols,
        imports: imports.into_iter().collect(),
        routes,
        package_name,
        used_tree_sitter: true,
    }
}
