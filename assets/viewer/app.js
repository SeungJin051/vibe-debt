(() => {
  const ICON_PATHS = {
    sidebarL: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><line x1="6" y1="3" x2="6" y2="13"/>',
    sidebarR: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><line x1="10" y1="3" x2="10" y2="13"/>',
    search:   '<circle cx="7" cy="7" r="4.5"/><line x1="10.5" y1="10.5" x2="14" y2="14"/>',
    graph:    '<circle cx="4" cy="4.5" r="1.7"/><circle cx="12" cy="4.5" r="1.7"/><circle cx="8" cy="12" r="1.7"/><line x1="5.4" y1="5.6" x2="7.2" y2="10.5"/><line x1="10.6" y1="5.6" x2="8.8" y2="10.5"/>',
    matrix:   '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><line x1="2.5" y1="6.5" x2="13.5" y2="6.5"/><line x1="6.5" y1="2.5" x2="6.5" y2="13.5"/>',
    flow:     '<circle cx="3.5" cy="8" r="1.5"/><circle cx="12.5" cy="8" r="1.5"/><line x1="5" y1="8" x2="11" y2="8"/><polyline points="8.8,5.8 11,8 8.8,10.2"/>',
    arch:     '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><circle cx="8" cy="8" r="2.2"/>',
    alert:    '<circle cx="8" cy="8" r="5.5"/><line x1="8" y1="5.2" x2="8" y2="8.4"/><circle cx="8" cy="10.8" r="0.5" fill="currentColor"/>',
    play:     '<polygon points="5,3.5 12.5,8 5,12.5" fill="currentColor" stroke="none"/>',
    stop:     '<rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" stroke="none"/>',
    arrowL:   '<line x1="12.5" y1="8" x2="3.5" y2="8"/><polyline points="7,4.5 3.5,8 7,11.5"/>',
    arrowR:   '<line x1="3.5" y1="8" x2="12.5" y2="8"/><polyline points="9,4.5 12.5,8 9,11.5"/>',
    expand:   '<polyline points="9.5,3 13,3 13,6.5"/><line x1="13" y1="3" x2="8.8" y2="7.2"/><polyline points="6.5,13 3,13 3,9.5"/><line x1="3" y1="13" x2="7.2" y2="8.8"/>',
  };
  const ic = (name, cls = 'ic', color = 'currentColor') =>
    `<svg class="${cls}" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg>`;

  const TYPE_META = {
    flow:         { code: 'FLOW', color: '#a5b4fc', ko: '실행 흐름', en: 'Flow' },
    module:       { code: 'MOD',  color: '#d4d4d8', ko: '모듈',      en: 'Module' },
    schema:       { code: 'DB',   color: '#67e8f9', ko: 'DB 스키마', en: 'Schema' },
    infra:        { code: 'INF',  color: '#fcd34d', ko: '인프라',    en: 'Infra' },
    pipeline:     { code: 'CI',   color: '#6ee7b7', ko: '파이프라인', en: 'Pipeline' },
    concept:      { code: 'DEF',  color: '#71717a', ko: '공유 개념', en: 'Concept' },
    architecture: { code: 'ARCH', color: '#f4f4f5', ko: '아키텍처',  en: 'Architecture' },
  };

  const PROFILE_LANES = {
    frontend: [
      { id: 'entry',   ko: 'FLOW / ENTRY',     en: 'FLOW / ENTRY' },
      { id: 'feature', ko: 'FEATURES / UI',    en: 'FEATURES / UI' },
      { id: 'client',  ko: 'STATE / API',      en: 'STATE / API' },
      { id: 'ops',     ko: 'BUILD / CI',       en: 'BUILD / CI' },
      { id: 'concept', ko: 'CONCEPTS',         en: 'CONCEPTS' },
    ],
    backend: [
      { id: 'entry',   ko: 'API / ENTRY',      en: 'API / ENTRY' },
      { id: 'domain',  ko: 'DOMAIN / SERVICE', en: 'DOMAIN / SERVICE' },
      { id: 'data',    ko: 'DATA / DB',        en: 'DATA / DB' },
      { id: 'ops',     ko: 'INFRA / CI',       en: 'INFRA / CI' },
      { id: 'concept', ko: 'CONCEPTS',         en: 'CONCEPTS' },
    ],
    fullstack: [
      { id: 'fe',       ko: 'FE / CLIENT',     en: 'FE / CLIENT' },
      { id: 'boundary', ko: 'API / BOUNDARY',  en: 'API / BOUNDARY' },
      { id: 'be',       ko: 'BE / DOMAIN',     en: 'BE / DOMAIN' },
      { id: 'infra',    ko: 'INFRA / DB / CI', en: 'INFRA / DB / CI' },
      { id: 'concept',  ko: 'CONCEPTS',        en: 'CONCEPTS' },
    ],
    library: [
      { id: 'entry',   ko: 'CLI / PUBLIC API', en: 'CLI / PUBLIC API' },
      { id: 'core',    ko: 'CORE ENGINE',      en: 'CORE ENGINE' },
      { id: 'adapter', ko: 'ADAPTERS / IO',    en: 'ADAPTERS / IO' },
      { id: 'ops',     ko: 'BUILD / CI',       en: 'BUILD / CI' },
      { id: 'concept', ko: 'CONCEPTS',         en: 'CONCEPTS' },
    ],
  };

  const I18N = {
    ko: {
      views: '워크스페이스', allObjects: '온톨로지 그래프', matrix: '구조 매트릭스',
      flows: '실행 흐름', types: '오브젝트 그룹', atlasSummary: '아틀라스 현황',
      searchPlaceholder: '기능, 파일명, 키워드 검색...',
      staleBanner: '코드 변경으로 업데이트가 필요한 노트가 {n}개 있습니다.', reviewNow: '변경된 노드 보기',
      fit: '맞춤', fitTitle: '화면 맞춤 (F)', playTrace: '흐름 재생 (T)', stopTrace: '중지 (T)',
      spreadLabel: '간격', spreadDown: '노드 간격 좁히기', spreadUp: '노드 간격 넓히기', spreadReset: '기본 간격(1.0x)으로 복원',
      filterAll: '전체', filterStale: '코드 변경됨', filterAiOnly: 'AI 보강만', expandDocs: '전체 문서', backToGraph: '이전으로 (Esc)',
      hints: '노드/연결선 클릭 · ⌘B 문서 패널 · ⌘K 검색 · 1/2/3/Space 뷰 · Flow ←/→ 스텝',
      briefTitle: '핵심 브리핑', csTitle: '핵심 개념 · CS 지식', connSection: '연결 관계 상세 (Connection Contracts)',
      noConn: '아직 연결된 다른 노드가 없습니다.', edgeViewTitle: '연결 관계 계약 (Connection Contract)',
      edgeNoDetail: '이 연결에 대한 상세 계약 문장이 아직 노트에 적혀 있지 않습니다. vibedebt-map으로 Connection Contracts 표를 보강하면 여기 표시됩니다.',
      onboardingTitle: '아직 매핑된 아틀라스가 없습니다',
      onboardingBody: 'AI 코딩 도구에 아래 문장을 붙여넣거나 터미널에서 vibe-debt bootstrap을 실행하면 네이티브 AST 스켈레톤이 즉시 생성됩니다.',
      onboardingPrompt: '이 레포의 핵심 실행 흐름과 모듈 구조를 vibe-debt 아틀라스에 정리해줘',
      copyBtn: '복사', copiedBtn: '복사됨',
    },
    en: {
      views: 'Workspace', allObjects: 'Ontology Graph', matrix: 'Structure Matrix',
      flows: 'Execution Flows', types: 'Object Groups', atlasSummary: 'Atlas Overview',
      searchPlaceholder: 'Search flows, files, keywords...',
      staleBanner: '{n} mapped notes are stale against current code changes.', reviewNow: 'Filter stale',
      fit: 'Fit', fitTitle: 'Fit view (F)', playTrace: 'Play Trace (T)', stopTrace: 'Stop (T)',
      spreadLabel: 'Gap', spreadDown: 'Decrease node spacing', spreadUp: 'Increase node spacing', spreadReset: 'Reset node spacing (1.0x)',
      filterAll: 'All', filterStale: 'Stale', filterAiOnly: 'Enriched only', expandDocs: 'Full Docs', backToGraph: 'Back (Esc)',
      hints: 'Click nodes or edges · ⌘B Pane · ⌘K Search · 1/2/3/Space Views · Flow ←/→ Steps',
      briefTitle: 'Quick Briefing', csTitle: 'Core Concepts & CS Foundations', connSection: 'Connection Contracts (Incoming & Outgoing)',
      noConn: 'No linked nodes yet.', edgeViewTitle: 'Connection Contract',
      edgeNoDetail: 'No explicit contract sentence found for this edge yet. Enrich the note with a Connection Contracts table via vibedebt-map.',
      onboardingTitle: 'No Atlas notes mapped yet',
      onboardingBody: 'Run vibe-debt bootstrap for an instant tree-sitter AST skeleton, or ask your AI coding agent:',
      onboardingPrompt: 'Map this repository core execution flows and modules into my vibe-debt Atlas',
      copyBtn: 'Copy', copiedBtn: 'Copied',
    },
  };

  let DATA = JSON.parse(document.getElementById('atlas-data').textContent);
  let nodeById = new Map();
  let keyLookup = new Map();
  let edgeList = [];
  let archNode = null;

  const state = {
    lang: DATA.language === 'ko' ? 'ko' : 'en',
    view: 'ontology',
    prevView: 'ontology',
    selectedId: null,
    selectedEdgeKey: null,
    hoveredId: null,
    activeFlowId: null,
    enabledTypes: new Set(['flow', 'module', 'schema', 'infra', 'pipeline']),
    aiOnly: false,
    statusFilter: 'all',
    inspCollapsed: false,
    bannerDismissed: false,
    listGroupBy: 'type',
    spread: 1.0,
    backStack: [],
    fwdStack: [],
    recentIds: [],
    traceTimer: null,
    traceStepIdx: -1,
    cmdOpen: false,
    cmdIndex: 0,
    cmdItems: [],
  };

  const cam = { x: 0, y: 0, scale: 0.9 };
  const baseObsPos = new Map();
  const obsPos = new Map();
  const flowPos = new Map();
  const nodeBoxCache = new Map();
  let baseLaneGuides = [];
  let activeLaneGuides = [];
  let layoutCenter = { x: 0, y: 0 };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t = (k) => (I18N[state.lang] && I18N[state.lang][k]) || I18N.en[k] || k;
  const typeLabel = (tp) => (TYPE_META[tp] && TYPE_META[tp][state.lang]) || tp;
  const typeCode = (tp) => (TYPE_META[tp] && TYPE_META[tp].code) || String(tp || '').toUpperCase();
  const typeColor = (tp) => (TYPE_META[tp] && TYPE_META[tp].color) || '#d4d4d8';
  const currentProfile = () => (PROFILE_LANES[DATA.repoProfile] ? DATA.repoProfile : 'fullstack');
  const getProfileLanes = () => PROFILE_LANES[currentProfile()];
  const nodeDotHtml = (n) => (n.stale ? '<span class="leg-stale" title="stale"></span>' : `<span class="legend-dot" style="background:${typeColor(n.type)}"></span>`);

  function primaryLayer(node) {
    if (node.type === 'concept') return 'concept';
    const profile = currentProfile();
    const ls = (node.layers || []).map((x) => String(x).toLowerCase());
    const hint = `${node.slug || ''} ${node.title || ''} ${(node.sourceFiles || []).slice(0, 4).join(' ')}`.toLowerCase();

    if (profile === 'frontend') {
      if (node.type === 'flow') return 'entry';
      if (node.type === 'pipeline' || node.type === 'infra' || node.type === 'schema' || ls.includes('infra') || ls.includes('ops') || /\b(build|target|profile|ci|deploy|docker|nginx|vite|webpack|config)\b/.test(hint)) return 'ops';
      if (ls.includes('boundary') || ls.includes('client') || ls.includes('state') || ls.includes('api') || /\b(api client|shared api|auth|manifest|menu access|store|state|hook|sdk|http|fetch|query|socket|cache|token|session)\b/.test(hint)) return 'client';
      return 'feature';
    }
    if (profile === 'backend') {
      if (node.type === 'schema' || ls.includes('data') || ls.includes('db')) return 'data';
      if (node.type === 'pipeline' || node.type === 'infra' || ls.includes('infra') || ls.includes('ops')) return 'ops';
      if (node.type === 'flow' || ls.includes('boundary') || ls.includes('api') || ls.includes('entry') || ls.includes('edge')) return 'entry';
      return 'domain';
    }
    if (profile === 'library') {
      if (node.type === 'pipeline' || node.type === 'infra' || node.type === 'schema' || ls.includes('infra') || ls.includes('ops')) return 'ops';
      if (node.type === 'flow' || ls.includes('fe') || ls.includes('entry') || ls.includes('cli')) return 'entry';
      if (ls.includes('boundary') || ls.includes('adapter') || ls.includes('io')) return 'adapter';
      return 'core';
    }
    if (node.type === 'infra' || node.type === 'schema' || node.type === 'pipeline') return 'infra';
    if (ls.includes('fe') || ls.includes('client') || ls.includes('ui')) return 'fe';
    if (ls.includes('boundary') || ls.includes('api') || ls.includes('edge')) return 'boundary';
    if (ls.includes('infra') || ls.includes('db') || ls.includes('data')) return 'infra';
    if (ls.includes('be') || ls.includes('core') || ls.includes('server')) return 'be';
    return node.type === 'flow' ? 'fe' : 'be';
  }

  function applyDataset(nextData) {
    DATA = nextData;
    nodeById = new Map();
    keyLookup = new Map();
    archNode = null;
    const allNodes = DATA.nodes || [];
    for (const n of allNodes) {
      n._layer = primaryLayer(n);
      n._inEdges = [];
      n._outEdges = [];
      n._degree = 0;
      nodeById.set(n.id, n);
      keyLookup.set(String(n.slug || '').toLowerCase(), n.id);
      keyLookup.set(String(n.title || '').toLowerCase(), n.id);
      keyLookup.set(String(n.relPath || '').replace(/\.md$/i, '').toLowerCase(), n.id);
      if (n.type === 'architecture') archNode = n;
    }

    edgeList = [];
    const seen = new Set();
    for (const raw of DATA.edges || []) {
      const a = nodeById.get(raw.source), b = nodeById.get(raw.target);
      if (!a || !b || a.type === 'architecture' || b.type === 'architecture') continue;
      const key = `${raw.source}->${raw.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const edgeObj = { key, source: raw.source, target: raw.target, contract: raw.contract || '', failure: raw.failure || '', anchor: raw.anchor || '' };
      edgeList.push(edgeObj);
      a._outEdges.push(edgeObj);
      b._inEdges.push(edgeObj);
      a._degree += 1;
      b._degree += 1;
    }

    const nonArch = allNodes.filter((n) => n.type !== 'architecture');
    if (nonArch.length <= 10) state.enabledTypes.add('concept');
    if (!state.activeFlowId || !nodeById.has(state.activeFlowId)) {
      state.activeFlowId = allNodes.find((n) => n.type === 'flow')?.id || null;
    }
    if (state.selectedId && !nodeById.has(state.selectedId)) state.selectedId = null;
    if (!state.selectedId && !state.selectedEdgeKey) {
      const first = allNodes.find((n) => n.type === 'flow') || nonArch[0] || archNode;
      if (first) state.selectedId = first.id;
    }
  }
  applyDataset(DATA);

  function wrapNodeTitle(rawTitle) {
    const clean = String(rawTitle || '').replace(/^(Flow|Module|Infra|Schema|Pipeline):\s*/i, '').trim() || 'Untitled';
    const visLen = (s) => [...s].reduce((n, ch) => n + (/[\u3000-\u9fff\uac00-\ud7af]/.test(ch) ? 1.75 : 1), 0);
    if (visLen(clean) <= 24) return [clean];
    const words = clean.split(/\s+/);
    if (words.length >= 2) {
      let l1 = '', l2 = '';
      for (const w of words) {
        if (!l1 || visLen(`${l1} ${w}`) <= 22) l1 = l1 ? `${l1} ${w}` : w;
        else l2 = l2 ? `${l2} ${w}` : w;
      }
      if (l2) return [l1, visLen(l2) > 24 ? `${l2.slice(0, 22)}…` : l2];
    }
    return [clean.slice(0, 22), clean.slice(22, 42) + (clean.length > 42 ? '…' : '')];
  }

  function measureNodeBox(n) {
    if (!n) return { w: 150, h: 32, rx: 7, lines: [''] };
    const cached = nodeBoxCache.get(n.id);
    if (cached && cached._title === n.title && cached._type === n.type) return cached;
    const lines = wrapNodeTitle(n.title);
    const visW = (s) => [...s].reduce((c, ch) => c + (/[\u3000-\u9fff\uac00-\ud7af]/.test(ch) ? 12.2 : 7.1), 0);
    const maxW = Math.max(...lines.map(visW), 56);
    const w = Math.round(Math.max(124, Math.min(234, maxW + (n.type !== 'module' ? 54 : 40))));
    const h = lines.length > 1 ? 46 : 32;
    const rx = n.type === 'flow' || n.type === 'concept' ? Math.round(h / 2) : 7;
    const box = { w, h, rx, lines, _title: n.title, _type: n.type };
    nodeBoxCache.set(n.id, box);
    return box;
  }

  let lastLayoutKey = '';

  function visibleGraphNodes() {
    let list = (DATA.nodes || []).filter((n) => n.type !== 'architecture' && state.enabledTypes.has(n.type));
    if (state.aiOnly) list = list.filter((n) => n.generatedBy !== 'bootstrap');
    if (state.statusFilter === 'stale') list = list.filter((n) => n.stale);
    return list;
  }

  const spreadStorageKey = () => `vibedebt-obs-spread:${DATA.repoSlug || 'default'}`;
  function loadSavedSpread() {
    try {
      const v = Number(localStorage.getItem(spreadStorageKey()));
      if (Number.isFinite(v) && v >= 1.0 && v <= 2.6) state.spread = Math.round(v * 100) / 100;
    } catch {}
  }
  function saveSpread() {
    try { localStorage.setItem(spreadStorageKey(), String(state.spread)); } catch {}
  }
  loadSavedSpread();

  function applySpreadPositions() {
    const s = state.spread, cx = layoutCenter.x, cy = layoutCenter.y;
    obsPos.clear();
    for (const [id, p] of baseObsPos.entries()) {
      obsPos.set(id, { x: cx + (p.x - cx) * s, y: cy + (p.y - cy) * s });
    }
    activeLaneGuides = baseLaneGuides.map((l) => ({
      ...l,
      x: cx + (l.x - cx) * s,
      bandW: Math.round(l.bandW * (0.72 + 0.28 * s)),
    }));
  }

  function ensureObsidianLayout(forceReset = false) {
    const mapNodes = visibleGraphNodes();
    if (!mapNodes.length) {
      baseObsPos.clear();
      obsPos.clear();
      baseLaneGuides = [];
      activeLaneGuides = [];
      lastLayoutKey = '';
      return;
    }
    const layoutKey = `${currentProfile()}|${mapNodes.map((n) => n.id).sort().join(',')}`;
    if (!forceReset && layoutKey === lastLayoutKey && baseObsPos.size === mapNodes.length) {
      applySpreadPositions();
      return;
    }
    lastLayoutKey = layoutKey;
    baseObsPos.clear();

    const profileLanes = getProfileLanes();
    const presentLanes = profileLanes.filter((l) => l.id !== 'concept' && mapNodes.some((n) => n._layer === l.id));
    const conceptNodes = mapNodes.filter((n) => n._layer === 'concept');

    // Bucket nodes strictly into their architectural swimlane
    const buckets = new Map();
    const activeLanes = presentLanes.length ? presentLanes : [{ id: 'all', ko: 'MODULES', en: 'MODULES' }];
    for (const l of activeLanes) buckets.set(l.id, []);
    for (const n of mapNodes) {
      if (n._layer === 'concept') continue;
      const targetKey = buckets.has(n._layer) ? n._layer : activeLanes[0].id;
      buckets.get(targetKey).push(n);
    }

    // Initial priority sort inside each lane: Flow first -> AI-enriched first -> higher degree -> title
    const typeRank = { flow: 0, module: 1, schema: 2, infra: 3, pipeline: 4, concept: 5 };
    const basePriority = (n) => [
      typeRank[n.type] ?? 9,
      n.generatedBy === 'bootstrap' ? 1 : 0,
      -(n._degree || 0),
      String(n.title || ''),
    ];
    const cmpNode = (a, b) => {
      const pa = basePriority(a), pb = basePriority(b);
      for (let i = 0; i < pa.length; i += 1) {
        if (pa[i] < pb[i]) return -1;
        if (pa[i] > pb[i]) return 1;
      }
      return 0;
    };
    for (const list of buckets.values()) list.sort(cmpNode);

    // 3-pass Barycenter crossing-minimization across adjacent swimlanes
    const visIdSet = new Set(mapNodes.map((n) => n.id));
    const adj = new Map(mapNodes.map((n) => [n.id, []]));
    for (const e of edgeList) {
      if (!visIdSet.has(e.source) || !visIdSet.has(e.target)) continue;
      adj.get(e.source).push(e.target);
      adj.get(e.target).push(e.source);
    }
    const normRank = new Map();
    const refreshRanks = () => {
      for (const l of activeLanes) {
        const list = buckets.get(l.id) || [];
        const denom = Math.max(1, list.length - 1);
        list.forEach((n, idx) => normRank.set(n.id, list.length === 1 ? 0.5 : idx / denom));
      }
    };
    refreshRanks();
    for (let pass = 0; pass < 3; pass += 1) {
      const order = pass % 2 === 0 ? activeLanes : [...activeLanes].reverse();
      for (const l of order) {
        const list = buckets.get(l.id) || [];
        if (list.length <= 2) continue;
        const laneSet = new Set(list.map((n) => n.id));
        const score = new Map();
        for (const n of list) {
          const extNbrs = (adj.get(n.id) || []).filter((id) => !laneSet.has(id) && normRank.has(id));
          if (extNbrs.length) {
            const avg = extNbrs.reduce((acc, id) => acc + normRank.get(id), 0) / extNbrs.length;
            // Subtle tie-bias so flows & AI-enriched notes stay slightly higher when connected equally
            score.set(n.id, avg + (n.type === 'flow' ? -0.06 : 0) + (n.generatedBy === 'bootstrap' ? 0.04 : 0));
          } else {
            score.set(n.id, (normRank.get(n.id) ?? 0.5) + (n.generatedBy === 'bootstrap' ? 0.35 : 0));
          }
        }
        list.sort((a, b) => (score.get(a.id) - score.get(b.id)) || cmpNode(a, b));
        refreshRanks();
      }
    }

    // Compute clean, collision-free column coordinates; split very dense lanes (>= 9 nodes) into 2 tidy sub-columns
    const LANE_GAP = 104;
    const SUBCOL_GAP = 26;
    const ROW_GAP = 22;
    const BAND_PAD = 24;

    const lanePlans = activeLanes.map((l) => {
      const list = buckets.get(l.id) || [];
      const subCols = list.length >= 18 ? 3 : list.length >= 9 ? 2 : 1;
      const colWidths = Array(subCols).fill(156);
      const rows = Math.ceil(list.length / subCols);
      const rowHeights = Array(rows).fill(34);
      list.forEach((n, idx) => {
        const box = measureNodeBox(n);
        const c = idx % subCols;
        const r = Math.floor(idx / subCols);
        if (box.w > colWidths[c]) colWidths[c] = box.w;
        if (box.h > rowHeights[r]) rowHeights[r] = box.h;
      });
      const contentW = colWidths.reduce((a, b) => a + b, 0) + (subCols - 1) * SUBCOL_GAP;
      const bandW = Math.max(contentW + BAND_PAD * 2, Math.max(110, (l[state.lang] || l.id).length * 8.4 + 44));
      const totalH = rowHeights.reduce((a, b) => a + b, 0) + Math.max(0, rows - 1) * ROW_GAP;
      return { lane: l, list, subCols, colWidths, rowHeights, contentW, bandW, totalH };
    });

    const maxLaneH = Math.max(220, ...lanePlans.map((p) => p.totalH));
    let curLeft = 60;
    baseLaneGuides = [];

    for (const plan of lanePlans) {
      const centerX = curLeft + plan.bandW / 2;
      baseLaneGuides.push({
        ...plan.lane,
        x: centerX,
        bandW: plan.bandW,
        count: plan.list.length,
      });

      const contentLeft = centerX - plan.contentW / 2;
      const colCenterX = [];
      let cxCursor = contentLeft;
      for (let c = 0; c < plan.subCols; c += 1) {
        colCenterX.push(cxCursor + plan.colWidths[c] / 2);
        cxCursor += plan.colWidths[c] + SUBCOL_GAP;
      }

      // Vertically center shorter lanes against the tallest lane for balanced architectural symmetry
      const topOffset = 84 + Math.round((maxLaneH - plan.totalH) * 0.35);
      const rowCenterY = [];
      let cyCursor = topOffset;
      for (let r = 0; r < plan.rowHeights.length; r += 1) {
        rowCenterY.push(cyCursor + plan.rowHeights[r] / 2);
        cyCursor += plan.rowHeights[r] + ROW_GAP;
      }

      plan.list.forEach((n, idx) => {
        const c = idx % plan.subCols;
        const r = Math.floor(idx / plan.subCols);
        baseObsPos.set(n.id, { x: colCenterX[c], y: rowCenterY[r] });
      });

      curLeft += plan.bandW + LANE_GAP;
    }

    // Place shared Concepts cleanly in a horizontal row beneath the swimlanes
    if (conceptNodes.length) {
      const totalSpanW = Math.max(300, curLeft - LANE_GAP - 60);
      const conceptY = 84 + maxLaneH + 74;
      const cBoxes = conceptNodes.map((n) => measureNodeBox(n));
      const sumW = cBoxes.reduce((a, b) => a + b.w, 0) + Math.max(0, conceptNodes.length - 1) * 24;
      let cx = 60 + (totalSpanW - sumW) / 2;
      conceptNodes.forEach((n, i) => {
        baseObsPos.set(n.id, { x: cx + cBoxes[i].w / 2, y: conceptY });
        cx += cBoxes[i].w + 24;
      });
    }

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of baseObsPos.values()) {
      if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
    }
    layoutCenter = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    applySpreadPositions();
  }

  function getFlowPipelineData(flowId) {
    const flowNode = nodeById.get(flowId) || (DATA.nodes || []).find((n) => n.type === 'flow');
    if (!flowNode) return { flowNode: null, steps: [], pipeEdges: [] };
    const steps = [], seen = new Set();
    if (Array.isArray(flowNode.flowSteps) && flowNode.flowSteps.length) {
      flowNode.flowSteps.forEach((st, idx) => {
        const tn = st.targetId ? nodeById.get(st.targetId) : null;
        if (tn && tn.type !== 'architecture' && !seen.has(tn.id)) {
          seen.add(tn.id);
          steps.push({ step: idx + 1, node: tn, anchor: st.anchor || tn.sourceFiles?.[0] || '', desc: st.text || tn.summary });
        }
      });
    }
    if (!steps.length) {
      const ord = Object.fromEntries(getProfileLanes().map((l, i) => [l.id, i]));
      [...new Set([...(flowNode.outgoingIds || []), ...(flowNode.incomingIds || [])])]
        .map((id) => nodeById.get(id))
        .filter((n) => n && n.type !== 'architecture' && n.type !== 'concept')
        .sort((a, b) => (ord[a._layer] ?? 9) - (ord[b._layer] ?? 9) || a.title.localeCompare(b.title))
        .forEach((n, idx) => steps.push({ step: idx + 1, node: n, anchor: n.sourceFiles?.[0] || '', desc: n.summary }));
    }
    if (!steps.length) steps.push({ step: 1, node: flowNode, anchor: flowNode.sourceFiles?.[0] || '', desc: flowNode.summary });

    flowPos.clear();
    let curX = 130;
    steps.forEach((st, idx) => {
      const box = measureNodeBox(st.node);
      if (idx > 0) curX += measureNodeBox(steps[idx - 1].node).w * 0.5 + box.w * 0.5 + 78;
      flowPos.set(st.node.id, { x: curX, y: 210 });
    });
    const pipeEdges = [];
    for (let i = 0; i < steps.length - 1; i += 1) {
      const a = steps[i].node.id, b = steps[i + 1].node.id;
      const direct = edgeList.find((e) => e.source === a && e.target === b) || edgeList.find((e) => e.source === b && e.target === a);
      pipeEdges.push({ key: direct ? direct.key : `${a}->${b}`, source: a, target: b, contract: direct?.contract || steps[i + 1].desc || '', stepIdx: i });
    }
    return { flowNode, steps, pipeEdges };
  }

  /* Markdown, Editor Links, ERD & Pipeline Visualizers */
  function editorHref(relFile, line) {
    const scheme = DATA.editorScheme || 'vscode';
    const cleanRoot = String(DATA.repoRoot || '').replace(/\\/g, '/').replace(/\/$/, '');
    const cleanRel = String(relFile || '').replace(/\\/g, '/').replace(/^\//, '');
    const rootBase = cleanRoot.split('/').pop();
    const dedupRel = rootBase && cleanRel.startsWith(`${rootBase}/`) ? cleanRel.slice(rootBase.length + 1) : cleanRel;
    const full = (cleanRoot ? `${cleanRoot}/${dedupRel}` : dedupRel).replace(/^\/+/, '');
    return `${scheme}://file/${encodeURI(full)}${line ? `:${line}` : ''}`;
  }

  function codeRefHtml(file, line = '', endLine = '', label = '') {
    const text = label || `${file}${line ? `:${line}${endLine && endLine !== line ? `-${endLine}` : ''}` : ''}`;
    return `<a class="code-ref" data-file="${esc(file)}"${line ? ` data-line="${esc(line)}"` : ''}${endLine ? ` data-end-line="${esc(endLine)}"` : ''} href="${editorHref(file, line)}">${esc(text)}</a>`;
  }

  function formatInline(raw) {
    const slots = [];
    const stash = (html) => { slots.push(html); return `\u0000S${slots.length - 1}\u0000`; };
    let s = esc(raw || '');
    s = s.replace(/`([^`]+)`/g, (_m, code) => {
      const am = code.match(/^([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?$/);
      if (am) return stash(codeRefHtml(am[1], am[2], am[3] || '', code));
      const fm = code.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})$/);
      if (fm && !/^https?:\/\//i.test(code)) return stash(codeRefHtml(fm[1], '', '', code));
      return stash(`<code>${code}</code>`);
    });
    // Also link bare file:line references (e.g., in Key Symbols tables written without backticks)
    s = s.replace(/(^|[\s([,;])([A-Za-z0-9_./-]+\.[A-Za-z][A-Za-z0-9]{0,7}):(\d+)(?:-(\d+))?(?=$|[\s)\],;.:])/g, (_m, pre, file, ln, endLn) => {
      if (/^https?$/i.test(file)) return _m;
      return `${pre}${stash(codeRefHtml(file, ln, endLn || ''))}`;
    });
    s = s.replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => {
      const id = keyLookup.get(target.trim().toLowerCase());
      const label = alias || target;
      return id ? stash(`<button class="wikilink-btn" data-jn="${esc(id)}">${label}</button>`) : stash(`<span class="pill">${label}</span>`);
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return s.replace(/\u0000S(\d+)\u0000/g, (_m, idx) => slots[Number(idx)] || '');
  }

  function renderMarkdown(md) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inCode = false, codeBuf = [], inUl = false, inOl = false, tbl = [];
    const flushLists = () => { if (inUl) { out.push('</ul>'); inUl = false; } if (inOl) { out.push('</ol>'); inOl = false; } };
    const flushTable = () => {
      if (tbl.length < 2) { tbl = []; return; }
      const parseRow = (l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const hdrs = parseRow(tbl[0]);
      const rows = tbl.slice(2).map(parseRow);
      out.push(`<div class="md-table-wrap"><table><thead><tr>${hdrs.map((h) => `<th>${formatInline(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${hdrs.map((_, i) => `<td>${formatInline(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      tbl = [];
    };
    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.trim().startsWith('```')) {
        flushLists(); flushTable();
        if (!inCode) { inCode = true; codeBuf = []; }
        else { inCode = false; out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`); }
        continue;
      }
      if (inCode) { codeBuf.push(rawLine); continue; }
      if (/^\s*\|.+\|\s*$/.test(line)) { flushLists(); tbl.push(line.trim()); continue; }
      if (tbl.length) flushTable();
      const tr = line.trim();
      if (!tr || tr.startsWith('<!--')) { flushLists(); continue; }
      if (tr.startsWith('### ')) { flushLists(); out.push(`<h3>${formatInline(tr.slice(4))}</h3>`); continue; }
      if (tr.startsWith('## ')) { flushLists(); out.push(`<h2>${formatInline(tr.slice(3))}</h2>`); continue; }
      if (tr.startsWith('# ')) { flushLists(); continue; }
      if (/^[-*]\s+/.test(tr)) {
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${formatInline(tr.replace(/^[-*]\s+/, ''))}</li>`);
        continue;
      }
      if (/^\d+\.\s+/.test(tr)) {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push(`<li>${formatInline(tr.replace(/^\d+\.\s+/, ''))}</li>`);
        continue;
      }
      flushLists();
      out.push(`<p>${formatInline(tr)}</p>`);
    }
    flushLists(); flushTable();
    return out.join('');
  }

  function renderSchemaErdSvg(node) {
    const sg = node.schemaGraph;
    if (!sg || !sg.tables?.length) return '';
    const tables = sg.tables, cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(tables.length))));
    const cw = 210, gx = 42, gy = 34, pos = new Map();
    let maxH = 0, totalW = 0;
    tables.forEach((tb, idx) => {
      const r = Math.floor(idx / cols), c = idx % cols;
      const h = 34 + Math.min(tb.columns.length, 6) * 18 + 10;
      const x = 16 + c * (cw + gx), y = 16 + r * 176;
      pos.set(tb.name.toLowerCase(), { x, y, w: cw, h });
      maxH = Math.max(maxH, y + h + 20);
      totalW = Math.max(totalW, x + cw + 20);
    });
    const edges = (sg.relations || []).map((rel) => {
      const a = pos.get(rel.fromTable.toLowerCase()), b = pos.get(rel.toTable.toLowerCase());
      if (!a || !b) return '';
      const x1 = a.x + a.w / 2, y1 = a.y + a.h / 2, x2 = b.x + b.w / 2, y2 = b.y + b.h / 2;
      return `<path class="erd-edge" data-ef="${esc(rel.fromTable.toLowerCase())}" data-et="${esc(rel.toTable.toLowerCase())}" d="M ${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 - 22} ${x2} ${y2}" />`;
    }).join('');
    const boxes = tables.map((tb) => {
      const p = pos.get(tb.name.toLowerCase());
      const fields = tb.columns.slice(0, 6).map((c, i) => `<text x="${p.x + 10}" y="${p.y + 42 + i * 18}" fill="var(--ink-2)" font-family="var(--font-mono)" font-size="11">${esc(c)}</text>`).join('');
      return `<g class="erd-table" data-etbl="${esc(tb.name.toLowerCase())}"><rect class="erd-box" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" /><text x="${p.x + 10}" y="${p.y + 20}" fill="var(--ink)" font-family="var(--font-mono)" font-size="12" font-weight="600">${esc(tb.name)}</text><line x1="${p.x}" y1="${p.y + 27}" x2="${p.x + p.w}" y2="${p.y + 27}" stroke="var(--border)" />${fields}</g>`;
    }).join('');
    return `<div><div class="sec-title"><span>ERD (${tables.length} tables · ${esc(node.engine || 'db')})</span></div><div class="erd-wrap"><svg width="${totalW}" height="${maxH}" viewBox="0 0 ${totalW} ${maxH}">${edges}${boxes}</svg></div></div>`;
  }

  function bindErdInteractions(root) {
    root.querySelectorAll('.erd-table').forEach((el) => {
      el.addEventListener('click', () => {
        const name = el.getAttribute('data-etbl'), wrap = el.closest('.erd-wrap');
        const wasHi = el.classList.contains('hi');
        wrap.querySelectorAll('.erd-table').forEach((tEl) => tEl.classList.remove('hi', 'dim'));
        wrap.querySelectorAll('.erd-edge').forEach((eEl) => eEl.classList.remove('hi', 'dim'));
        if (wasHi) return;
        const related = new Set([name]);
        wrap.querySelectorAll('.erd-edge').forEach((eEl) => {
          const hit = eEl.getAttribute('data-ef') === name || eEl.getAttribute('data-et') === name;
          eEl.classList.add(hit ? 'hi' : 'dim');
          if (hit) { related.add(eEl.getAttribute('data-ef')); related.add(eEl.getAttribute('data-et')); }
        });
        wrap.querySelectorAll('.erd-table').forEach((tEl) => tEl.classList.add(related.has(tEl.getAttribute('data-etbl')) ? 'hi' : 'dim'));
      });
    });
  }

  function renderPipelineTrackHtml(node) {
    const stages = node.pipelineStages || [];
    if (!stages.length) return '';
    return `<div><div class="sec-title"><span>CI/CD Stages (${stages.length})</span></div><div class="pipe-track">${stages.map((st, idx) =>
      `${idx > 0 ? '<span style="color:var(--ink-4)">→</span>' : ''}<div class="pipe-stage"><div style="font-size:12.5px;font-weight:600;color:var(--ink)">${esc(st.name)}</div><div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-3);margin-top:2px">${esc(st.condition || st.target || '')}</div>${st.runs ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-2);margin-top:5px">${esc(st.runs)}</div>` : ''}</div>`
    ).join('')}</div></div>`;
  }

  /* Chrome: Topbar, Breadcrumbs, Statusbar */
  let chromeIconsReady = false;
  function renderChrome() {
    if (!chromeIconsReady) {
      chromeIconsReady = true;
      document.getElementById('toggleInspBtn').innerHTML = ic('sidebarR');
      document.getElementById('histBackBtn').innerHTML = ic('arrowL', 'ic-sm');
      document.getElementById('histFwdBtn').innerHTML = ic('arrowR', 'ic-sm');
      document.getElementById('cmdIcon').innerHTML = ic('search', 'ic-sm');
      document.getElementById('bannerIcon').innerHTML = ic('alert', 'ic-sm', 'var(--stale)');
    }
    document.getElementById('toggleInspBtn').classList.toggle('active', !state.inspCollapsed);
    document.getElementById('histBackBtn').disabled = state.backStack.length === 0;
    document.getElementById('histFwdBtn').disabled = state.fwdStack.length === 0;
    document.getElementById('langBtn').textContent = state.lang.toUpperCase();
    document.getElementById('cmdLabel').textContent = t('searchPlaceholder');
    document.getElementById('cmdInput').placeholder = t('searchPlaceholder');

    const archTitle = archNode ? (state.lang === 'ko' ? '아키텍처 개요 보기' : 'Open Architecture Overview') : '';
    const crumbs = [`<button class="crumb-btn" id="crumbRepo" title="${esc(archTitle)}">${esc(DATA.repoSlug || 'atlas')}</button>`];
    const sel = nodeById.get(state.selectedId);
    const selEdge = state.selectedEdgeKey ? edgeList.find((e) => e.key === state.selectedEdgeKey) : null;
    if (selEdge) {
      const a = nodeById.get(selEdge.source), b = nodeById.get(selEdge.target);
      crumbs.push('<span class="brand-sep">/</span>', `<span class="crumb-cur">${esc(a ? a.title : selEdge.source)} → ${esc(b ? b.title : selEdge.target)}</span>`);
    } else if (sel) {
      crumbs.push('<span class="brand-sep">/</span>', `<span class="crumb-cur">${esc(sel.title)}</span>`);
    }
    document.getElementById('crumbBar').innerHTML = crumbs.join('');
    document.getElementById('crumbRepo')?.addEventListener('click', () => {
      state.selectedEdgeKey = null;
      if (archNode) {
        state.inspCollapsed = false;
        selectNode(archNode.id, true, { animate: false });
      }
      if (state.view !== 'ontology') switchView('ontology');
      fitCanvasToWorld(false, true);
    });

    document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-view') === state.view));
    const lp = document.getElementById('livePill');
    if (lp) lp.style.display = DATA.liveApi ? 'inline-flex' : 'none';

    const staleCount = (DATA.nodes || []).filter((n) => n.type !== 'architecture' && n.stale).length;
    const banner = document.getElementById('staleBanner');
    if (staleCount > 0 && !state.bannerDismissed) {
      banner.classList.remove('hidden');
      document.getElementById('staleBannerText').textContent = t('staleBanner').replace('{n}', String(staleCount));
      document.getElementById('openDeskFromBanner').textContent = t('reviewNow');
    } else {
      banner.classList.add('hidden');
    }

    const hideInsp = state.inspCollapsed || state.view === 'docs';
    document.getElementById('inspector').classList.toggle('collapsed', hideInsp);
    document.getElementById('splitter')?.classList.toggle('hidden', hideInsp);
    renderStatusbar();
  }

  function renderStatusbar() {
    const allNodes = (DATA.nodes || []).filter((n) => n.type !== 'architecture');
    const staleCount = allNodes.filter((n) => n.stale).length;
    document.getElementById('statusHints').textContent = t('hints');
    document.getElementById('statusStats').textContent = `${allNodes.length} nodes · ${edgeList.length} edges${staleCount ? ` · ${staleCount} stale` : ''}`;
  }

  /* Center Stage Renderers */
  function rectEdgeLine(ax, ay, aBox, bx, by, bBox) {
    const dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return { x1: ax, y1: ay, x2: bx, y2: by };
    const clip = (box, vx, vy, pad) => {
      const hw = box.w / 2 + pad, hh = box.h / 2 + pad;
      const tx = Math.abs(vx) > 1e-4 ? hw / Math.abs(vx) : 1e9;
      const ty = Math.abs(vy) > 1e-4 ? hh / Math.abs(vy) : 1e9;
      return Math.min(tx, ty);
    };
    const t1 = clip(aBox, dx, dy, 3), t2 = clip(bBox, -dx, -dy, 5);
    return t1 + t2 >= 0.92
      ? { x1: ax, y1: ay, x2: bx, y2: by }
      : { x1: ax + dx * t1, y1: ay + dy * t1, x2: bx - dx * t2, y2: by - dy * t2 };
  }

  function edgeBezierPath(ax, ay, aBox, bx, by, bBox) {
    const dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
    // Same-column vertical edge: sweep smoothly along the right outer edge instead of cutting through labels
    if (Math.abs(dx) < 70) {
      const x1 = ax + aBox.w / 2 + 2;
      const x2 = bx + bBox.w / 2 + 4;
      const span = Math.abs(dy);
      const bulge = Math.min(82, Math.max(26, span * 0.22));
      const cx = Math.max(x1, x2) + bulge;
      return `M ${x1.toFixed(1)} ${ay.toFixed(1)} C ${cx.toFixed(1)} ${ay.toFixed(1)}, ${cx.toFixed(1)} ${by.toFixed(1)}, ${x2.toFixed(1)} ${by.toFixed(1)}`;
    }
    // Cross-column edge: anchor at left/right mid-ports with calm horizontal S-curve (Linear/Figma style)
    const dir = dx > 0 ? 1 : -1;
    const x1 = ax + dir * (aBox.w / 2 + 2);
    const x2 = bx - dir * (bBox.w / 2 + 5);
    const horiz = Math.abs(x2 - x1);
    const cp = Math.max(36, Math.min(140, horiz * 0.44));
    const c1x = x1 + dir * cp;
    const c2x = x2 - dir * cp;
    return `M ${x1.toFixed(1)} ${ay.toFixed(1)} C ${c1x.toFixed(1)} ${ay.toFixed(1)}, ${c2x.toFixed(1)} ${by.toFixed(1)}, ${x2.toFixed(1)} ${by.toFixed(1)}`;
  }

  function renderLaneGuidesHtml(minY, maxY) {
    return activeLaneGuides.map((l) => {
      const lbl = l[state.lang] || l.id;
      const cntTxt = l.count != null ? ` ${l.count}` : '';
      const pw = Math.max(96, (lbl.length + cntTxt.length) * 7.8 + 28);
      const hy = Math.round(minY - 24);
      const bandX = l.x - (l.bandW || 240) / 2;
      const bandTop = hy - 16;
      const bandH = Math.max(120, Math.round(maxY - bandTop + 16));
      return `<rect class="lane-band" x="${bandX.toFixed(1)}" y="${bandTop}" width="${(l.bandW || 240).toFixed(1)}" height="${bandH}" rx="12" />` +
        `<rect class="region-guide-pill" x="${(l.x - pw / 2).toFixed(1)}" y="${hy - 11}" width="${pw.toFixed(1)}" height="22" rx="6" />` +
        `<text class="region-guide-lbl" x="${l.x.toFixed(1)}" y="${hy + 4}" text-anchor="middle">${esc(lbl)}<tspan class="region-guide-cnt">${esc(cntTxt)}</tspan></text>`;
    }).join('');
  }

  function renderPillNodeInner(n, box) {
    const hw = box.w / 2, hh = box.h / 2, col = n.stale ? 'var(--stale)' : typeColor(n.type);
    const isSkel = n.generatedBy === 'bootstrap';
    const fill = isSkel ? '#0d0e13' : n.type === 'flow' ? '#15182e' : n.type === 'schema' ? '#101a21' : n.type === 'pipeline' ? '#101b17' : n.type === 'infra' ? '#1c1810' : '#15171e';
    const stroke = n.stale ? 'var(--stale)'
      : isSkel ? 'rgba(255,255,255,0.11)'
      : n.type === 'flow' ? 'rgba(165,180,252,0.58)'
      : n.type === 'schema' ? 'rgba(103,232,249,0.48)'
      : n.type === 'pipeline' ? 'rgba(110,231,183,0.48)'
      : n.type === 'infra' ? 'rgba(252,211,77,0.48)'
      : 'rgba(255,255,255,0.22)';
    const dash = n.stale ? 'stroke-dasharray="4 3"' : isSkel ? 'stroke-dasharray="3 3"' : (n.type === 'schema' || n.type === 'pipeline' || n.type === 'infra') ? 'stroke-dasharray="4 2.5"' : '';
    const gx = hw - 13;
    const glyph = n.type === 'flow' ? `<path d="M ${gx} -4 L ${gx + 4} 0 L ${gx} 4 L ${gx - 4} 0 Z" fill="none" stroke="${col}" stroke-width="1.2" opacity="0.72" />`
      : n.type === 'schema' ? `<g transform="translate(${gx - 5},-5)" fill="none" stroke="${col}" stroke-width="1.15" opacity="0.75"><ellipse cx="5" cy="2.2" rx="4" ry="1.6"/><path d="M1 2.2v5.4c0 .9 1.8 1.6 4 1.6s4-.7 4-1.6V2.2"/></g>`
      : n.type === 'pipeline' ? `<polygon points="${gx - 3.5},-3 ${gx + 3.5},-3 ${gx + 5.5},0 ${gx + 3.5},3 ${gx - 3.5},3 ${gx - 5.5},0" fill="none" stroke="${col}" stroke-width="1.15" opacity="0.75" />`
      : n.type === 'infra' ? `<g transform="translate(${gx - 4.5},-4.5)" fill="none" stroke="${col}" stroke-width="1.1" opacity="0.75"><rect x="0" y="0" width="9" height="3.8" rx="1"/><rect x="0" y="5.2" width="9" height="3.8" rx="1"/></g>` : '';
    const tx = -hw + 22;
    const lblHtml = box.lines.length === 1
      ? `<text class="obs-lbl" x="${tx}" y="4">${esc(box.lines[0])}</text>`
      : `<text class="obs-lbl" x="${tx}" y="-3">${esc(box.lines[0])}</text><text class="obs-lbl" x="${tx}" y="11">${esc(box.lines[1])}</text>`;
    const dotHtml = isSkel
      ? `<circle cx="${(-hw + 12).toFixed(1)}" cy="0" r="3" fill="none" stroke="${col}" stroke-width="1.3" opacity="0.7" />`
      : `<circle cx="${(-hw + 12).toFixed(1)}" cy="0" r="3.4" fill="${col}" />`;
    return `<rect class="obs-ring-sel" x="${(-hw - 3).toFixed(1)}" y="${(-hh - 3).toFixed(1)}" width="${box.w + 6}" height="${box.h + 6}" rx="${box.rx + 2}" />` +
      `<rect class="obs-core" x="${(-hw).toFixed(1)}" y="${(-hh).toFixed(1)}" width="${box.w}" height="${box.h}" rx="${box.rx}" fill="${fill}" stroke="${stroke}" stroke-width="${n.type === 'flow' ? '1.35' : isSkel ? '1' : '1.2'}" ${dash} />` +
      `${dotHtml}${lblHtml}${glyph}`;
  }

  function renderStage(refit = false) {
    const stage = document.getElementById('centerStage');
    const nonArch = (DATA.nodes || []).filter((n) => n.type !== 'architecture');
    if (!nonArch.length && state.view !== 'docs') {
      stage.innerHTML = `<div class="page-wrap"><div class="onboarding-card"><h2>${esc(t('onboardingTitle'))}</h2><p>${esc(t('onboardingBody'))}</p><div class="onboarding-code" id="onboardPrompt">${esc(t('onboardingPrompt'))}</div><button class="btn-copy" id="copyOnboardBtn">${esc(t('copyBtn'))}</button></div></div>`;
      document.getElementById('copyOnboardBtn')?.addEventListener('click', (ev) => {
        navigator.clipboard?.writeText(t('onboardingPrompt')).catch(() => {});
        ev.currentTarget.textContent = t('copiedBtn');
      });
      return;
    }
    if (state.view === 'ontology') renderObsidianGraph(stage, refit);
    else if (state.view === 'flow') renderObsidianFlow(stage, refit);
    else if (state.view === 'list') renderLinearList(stage);
    else if (state.view === 'matrix') renderCoverageMatrix(stage);
    else if (state.view === 'docs') renderDocsReader(stage);
  }

  function renderObsidianGraph(stage, refit) {
    ensureObsidianLayout(false);
    const visNodes = visibleGraphNodes();
    const visIds = new Set(visNodes.map((n) => n.id));
    const visEdges = edgeList.filter((e) => visIds.has(e.source) && visIds.has(e.target));
    const allMapNodes = (DATA.nodes || []).filter((n) => n.type !== 'architecture');
    const staleTotal = allMapNodes.filter((n) => n.stale).length;
    const aiTotal = allMapNodes.filter((n) => n.generatedBy !== 'bootstrap').length;
    const skelTotal = allMapNodes.length - aiTotal;
    const selId = state.selectedId && visIds.has(state.selectedId) ? state.selectedId : null;
    const selEdge = state.selectedEdgeKey ? visEdges.find((e) => e.key === state.selectedEdgeKey) : null;
    const inN = new Set(), outN = new Set();
    if (selEdge) { inN.add(selEdge.source); outN.add(selEdge.target); }
    else if (selId) {
      visEdges.forEach((e) => { if (e.target === selId) inN.add(e.source); if (e.source === selId) outN.add(e.target); });
    }

    let minY = 60, maxY = 520;
    if (visNodes.length) {
      const ys = visNodes.map((n) => obsPos.get(n.id)?.y ?? 200);
      minY = Math.min(...ys) - 42;
      maxY = Math.max(...ys) + 46;
    }

    const subbarHtml = staleTotal > 0
      ? `<div class="subbar"><div class="subbar-g"><button class="chip ${state.statusFilter === 'all' ? 'active' : ''}" data-sf="all">${esc(t('filterAll'))} (${visNodes.length})</button><button class="chip stale-chip ${state.statusFilter === 'stale' ? 'active' : ''}" data-sf="stale">${esc(t('filterStale'))} (${staleTotal})</button></div></div>`
      : '';
    const legendTypes = ['flow', 'module', 'schema', 'infra', 'pipeline', 'concept']
      .map((tp) => ({ tp, cnt: allMapNodes.filter((n) => n.type === tp).length }))
      .filter((x) => x.cnt > 0);
    const aiToggleHtml = aiTotal > 0 && skelTotal > 0
      ? `<span class="leg-sep"></span><button class="leg-btn leg-ai-btn${state.aiOnly ? ' active' : ''}" id="aiOnlyToggle" title="${esc(t('filterAiOnly'))}"><span>${esc(t('filterAiOnly'))}</span><span class="leg-cnt">${aiTotal}</span></button>`
      : '';

    const isDense = visEdges.length > 120;
    const hasLockedFocus = Boolean(selId || selEdge);

    stage.innerHTML =
      subbarHtml +
      '<div class="canvas-wrap" id="canvasWrap">' +
        (legendTypes.length || staleTotal > 0
          ? `<div class="canvas-legend">${legendTypes.map(({ tp, cnt }) => {
              const on = state.enabledTypes.has(tp);
              return `<button class="leg-btn${on ? '' : ' off'}" data-tt="${tp}" title="${esc(typeLabel(tp))}"><span class="legend-dot" style="background:${on ? typeColor(tp) : 'transparent'};border:1.5px solid ${typeColor(tp)}"></span><span>${esc(typeLabel(tp))}</span><span class="leg-cnt">${cnt}</span></button>`;
            }).join('')}${aiToggleHtml}${staleTotal > 0 ? `<span class="leg-item"><span class="leg-stale"></span>${esc(t('filterStale'))}</span>` : ''}</div>`
          : '') +
        `<svg class="onto-svg${isDense ? ' dense-graph' : ''}${hasLockedFocus ? ' has-focus' : ''}" id="ontoSvg"><defs>` +
          '<marker id="arrIn" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5.6" markerHeight="5.6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="#93c5fd" /></marker>' +
          '<marker id="arrOut" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5.6" markerHeight="5.6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="#f4f4f5" /></marker>' +
        `</defs><g id="ontoWorld" transform="translate(${cam.x},${cam.y}) scale(${cam.scale})">` +
          `<g id="guidesLayer">${renderLaneGuidesHtml(minY, maxY)}</g>` +
          `<g id="edgesLayer">${visEdges.map((e) => {
            const a = obsPos.get(e.source), b = obsPos.get(e.target);
            if (!a || !b) return '';
            const d = edgeBezierPath(a.x, a.y, measureNodeBox(nodeById.get(e.source)), b.x, b.y, measureNodeBox(nodeById.get(e.target)));
            return `<g class="obs-edge-g" data-ekey="${esc(e.key)}" data-src="${esc(e.source)}" data-tgt="${esc(e.target)}" data-contract="${esc(e.contract)}"><path class="obs-edge-hit" d="${d}" /><path class="obs-edge" d="${d}" /></g>`;
          }).join('')}</g>` +
          `<g id="nodesLayer">${visNodes.map((n) => {
            const p = obsPos.get(n.id);
            if (!p) return '';
            const box = measureNodeBox(n);
            const isSkel = n.generatedBy === 'bootstrap';
            return `<g class="obs-node ${isSkel ? 'skeleton ' : ''}${n.status === 'verified' ? 'verified' : ''}" data-nid="${esc(n.id)}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">${renderPillNodeInner(n, box)}</g>`;
          }).join('')}</g>` +
        '</g></svg><div class="edge-tip" id="edgeTip"></div>' +
        `<div class="canvas-hud"><button class="hud-btn" id="zOut">−</button><span class="hud-btn" id="zPct" style="cursor:default;font-family:var(--font-mono)">${Math.round(cam.scale * 100)}%</span><button class="hud-btn" id="zIn">+</button><span class="hud-sep"></span><button class="hud-btn" id="fitB" title="${esc(t('fitTitle'))}">${esc(t('fit'))}</button><span class="hud-sep"></span><button class="hud-btn" id="spOut" title="${esc(t('spreadDown'))}"${state.spread <= 1.0 ? ' disabled' : ''}>−</button><button class="hud-btn" id="spVal" title="${esc(t('spreadReset'))}" style="font-family:var(--font-mono)">${esc(t('spreadLabel'))} ${state.spread.toFixed(2).replace(/\.?0+$/, '')}x</button><button class="hud-btn" id="spIn" title="${esc(t('spreadUp'))}"${state.spread >= 2.6 ? ' disabled' : ''}>+</button></div>` +
      '</div>';

    indexOntologySvgDom();
    updateHighlightInPlace();

    stage.querySelectorAll('[data-sf]').forEach((b) => b.addEventListener('click', () => { state.statusFilter = b.getAttribute('data-sf'); renderStage(true); }));
    stage.querySelectorAll('[data-tt]').forEach((b) => b.addEventListener('click', () => {
      const tp = b.getAttribute('data-tt');
      if (state.enabledTypes.has(tp) && state.enabledTypes.size > 1) state.enabledTypes.delete(tp);
      else state.enabledTypes.add(tp);
      renderStage(true);
    }));
    document.getElementById('aiOnlyToggle')?.addEventListener('click', () => {
      state.aiOnly = !state.aiOnly;
      state.hoveredId = null;
      renderStage(true);
    });
    bindCanvasInteractions(false);
    if (refit) fitCanvasToWorld(false);
  }

  let svgDom = null;
  function indexOntologySvgDom() {
    const svg = document.getElementById('ontoSvg');
    if (!svg) { svgDom = null; return; }
    const nodeEls = new Map();
    const edgesByNode = new Map();
    const edgeByKey = new Map();
    svg.querySelectorAll('.obs-node').forEach((el) => {
      const id = el.getAttribute('data-nid');
      if (id) nodeEls.set(id, el);
    });
    svg.querySelectorAll('.obs-edge-g').forEach((g) => {
      const src = g.getAttribute('data-src'), tgt = g.getAttribute('data-tgt'), key = g.getAttribute('data-ekey');
      const path = g.querySelector('.obs-edge');
      if (!path) return;
      const rec = { key, src, tgt, path };
      if (key) edgeByKey.set(key, rec);
      if (src) { if (!edgesByNode.has(src)) edgesByNode.set(src, []); edgesByNode.get(src).push(rec); }
      if (tgt && tgt !== src) { if (!edgesByNode.has(tgt)) edgesByNode.set(tgt, []); edgesByNode.get(tgt).push(rec); }
    });
    svgDom = { svg, nodeEls, edgesByNode, edgeByKey, hiNodes: new Set(), hiEdges: new Set(), hoveredEl: null };
  }

  function updateHighlightInPlace() {
    if (!svgDom || state.view !== 'ontology') return;
    const { svg, nodeEls, edgesByNode, edgeByKey, hiNodes, hiEdges } = svgDom;
    if (!svg.isConnected) { indexOntologySvgDom(); if (!svgDom) return; }

    // Clear ONLY previously highlighted elements (O(degree) instead of scanning all 360+ edges)
    for (const path of hiEdges) {
      path.classList.remove('hi-in', 'hi-out', 'hi-edge-sel');
      path.removeAttribute('marker-end');
    }
    hiEdges.clear();
    for (const el of hiNodes) {
      el.classList.remove('selected', 'neighbor', 'hovered');
    }
    hiNodes.clear();
    if (svgDom.hoveredEl) {
      svgDom.hoveredEl.classList.remove('hovered');
      svgDom.hoveredEl = null;
    }

    const selId = state.selectedId && nodeEls.has(state.selectedId) ? state.selectedId : null;
    const selKey = state.selectedEdgeKey && edgeByKey.has(state.selectedEdgeKey) ? state.selectedEdgeKey : null;
    const hovId = state.hoveredId && nodeEls.has(state.hoveredId) ? state.hoveredId : null;
    const hasLockedFocus = Boolean(selId || selKey);

    // Only dim unrelated nodes/edges on deliberate click selection — hovering never strobes the canvas!
    svg.classList.toggle('has-focus', hasLockedFocus);

    const markNode = (id, cls) => {
      const el = nodeEls.get(id);
      if (el) { el.classList.add(cls); hiNodes.add(el); }
    };
    const markEdge = (rec, cls, marker) => {
      rec.path.classList.add(cls);
      if (marker) rec.path.setAttribute('marker-end', marker);
      hiEdges.add(rec.path);
    };

    if (selKey) {
      const rec = edgeByKey.get(selKey);
      if (rec) {
        markEdge(rec, 'hi-edge-sel', 'url(#arrOut)');
        markNode(rec.src, 'neighbor');
        markNode(rec.tgt, 'neighbor');
      }
    } else if (selId) {
      markNode(selId, 'selected');
      for (const rec of edgesByNode.get(selId) || []) {
        if (rec.tgt === selId) { markEdge(rec, 'hi-in', 'url(#arrIn)'); markNode(rec.src, 'neighbor'); }
        else if (rec.src === selId) { markEdge(rec, 'hi-out', 'url(#arrOut)'); markNode(rec.tgt, 'neighbor'); }
      }
    } else if (hovId) {
      // Calm local hover spotlight when nothing is selected: light up hovered node + its own edges only
      markNode(hovId, 'hovered');
      for (const rec of edgesByNode.get(hovId) || []) {
        if (rec.tgt === hovId) { markEdge(rec, 'hi-in', 'url(#arrIn)'); markNode(rec.src, 'neighbor'); }
        else if (rec.src === hovId) { markEdge(rec, 'hi-out', 'url(#arrOut)'); markNode(rec.tgt, 'neighbor'); }
      }
    }

    // Subtle hover ring on another node even while a selection is locked (without flashing the selection)
    if (hasLockedFocus && hovId && hovId !== selId) {
      const hEl = nodeEls.get(hovId);
      if (hEl) { hEl.classList.add('hovered'); svgDom.hoveredEl = hEl; }
    }
  }

  function setSpread(nextSpread) {
    const clamped = Math.round(Math.max(1.0, Math.min(2.6, nextSpread)) * 100) / 100;
    if (clamped === state.spread) return;
    cancelCameraAnim();
    const oldSpread = state.spread;
    state.spread = clamped;
    saveSpread();
    applySpreadPositions();

    // Keep the visual anchor (selected node or layout center) stationary while spacing expands/contracts
    const anchorBase = state.selectedId && baseObsPos.has(state.selectedId) ? baseObsPos.get(state.selectedId) : layoutCenter;
    const oldAx = layoutCenter.x + (anchorBase.x - layoutCenter.x) * oldSpread;
    const oldAy = layoutCenter.y + (anchorBase.y - layoutCenter.y) * oldSpread;
    const newAx = layoutCenter.x + (anchorBase.x - layoutCenter.x) * clamped;
    const newAy = layoutCenter.y + (anchorBase.y - layoutCenter.y) * clamped;
    cam.x -= (newAx - oldAx) * cam.scale;
    cam.y -= (newAy - oldAy) * cam.scale;
    applyCamera();

    const visNodes = visibleGraphNodes();
    let minY = 60, maxY = 520;
    if (visNodes.length) {
      const ys = visNodes.map((n) => obsPos.get(n.id)?.y ?? 200);
      minY = Math.min(...ys) - 42;
      maxY = Math.max(...ys) + 46;
    }
    const guides = document.getElementById('guidesLayer');
    if (guides) guides.innerHTML = renderLaneGuidesHtml(minY, maxY);
    document.querySelectorAll('#nodesLayer .obs-node').forEach((el) => {
      const p = obsPos.get(el.getAttribute('data-nid'));
      if (p) el.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
    });
    document.querySelectorAll('#edgesLayer .obs-edge-g').forEach((g) => {
      const s = g.getAttribute('data-src'), tg = g.getAttribute('data-tgt');
      const a = obsPos.get(s), b = obsPos.get(tg);
      if (!a || !b) return;
      const d = edgeBezierPath(a.x, a.y, measureNodeBox(nodeById.get(s)), b.x, b.y, measureNodeBox(nodeById.get(tg)));
      g.querySelectorAll('path').forEach((pt) => pt.setAttribute('d', d));
    });
    const spVal = document.getElementById('spVal'), spOut = document.getElementById('spOut'), spIn = document.getElementById('spIn');
    if (spVal) spVal.textContent = `${t('spreadLabel')} ${state.spread.toFixed(2).replace(/\.?0+$/, '')}x`;
    if (spOut) spOut.disabled = state.spread <= 1.0;
    if (spIn) spIn.disabled = state.spread >= 2.6;
  }

  function renderObsidianFlow(stage, refit) {
    const flows = (DATA.nodes || []).filter((n) => n.type === 'flow');
    if (!flows.length) { switchView('ontology'); return; }
    const { flowNode, steps, pipeEdges } = getFlowPipelineData(state.activeFlowId);

    const flowChipsHtml = flows.map((f, idx) => {
      const label = f.title.replace(/^Flow:\s*/i, '');
      const stepCount = (f.flowSteps || []).length;
      const active = flowNode && f.id === flowNode.id;
      return `<button class="flow-chip ${active ? 'active' : ''}" data-pf="${esc(f.id)}" title="${esc(f.title)}"><span class="flow-chip-idx">${String(idx + 1).padStart(2, '0')}</span><span class="flow-chip-lbl">${esc(label)}</span>${stepCount ? `<span class="flow-chip-cnt">${stepCount}</span>` : ''}</button>`;
    }).join('');

    stage.innerHTML =
      `<div class="flow-subbar"><div class="flow-chips" id="flowChips">${flowChipsHtml}</div><div class="flow-actions"><button class="tb-btn active" id="traceBtn" style="height:28px">${ic('play', 'ic-sm')}<span>${esc(t('playTrace'))}</span></button></div></div>` +
      '<div class="canvas-wrap" id="canvasWrap">' +
      (flowNode ? `<div class="flow-desc-bar"><div class="flow-desc-title">${esc(flowNode.title)}</div>${flowNode.summary && flowNode.summary !== flowNode.title ? `<div class="flow-desc-body">${formatInline(flowNode.summary)}</div>` : ''}</div>` : '') +
      '<svg class="onto-svg" id="ontoSvg"><defs><marker id="arrPipe" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="#d4d4d8" /></marker></defs>' +
      `<g id="ontoWorld" transform="translate(${cam.x},${cam.y}) scale(${cam.scale})">` +
      `<g id="edgesLayer">${pipeEdges.map((e) => {
        const a = flowPos.get(e.source), b = flowPos.get(e.target);
        const seg = rectEdgeLine(a.x, a.y, measureNodeBox(nodeById.get(e.source)), b.x, b.y, measureNodeBox(nodeById.get(e.target)));
        return `<g class="obs-edge-g" data-ekey="${esc(e.key)}" data-src="${esc(e.source)}" data-tgt="${esc(e.target)}" data-contract="${esc(e.contract)}"><line class="obs-edge-hit" x1="${seg.x1.toFixed(1)}" y1="${seg.y1.toFixed(1)}" x2="${seg.x2.toFixed(1)}" y2="${seg.y2.toFixed(1)}" /><line class="obs-edge hi-flow" data-pe="${e.stepIdx}" x1="${seg.x1.toFixed(1)}" y1="${seg.y1.toFixed(1)}" x2="${seg.x2.toFixed(1)}" y2="${seg.y2.toFixed(1)}" marker-end="url(#arrPipe)" /></g>`;
      }).join('')}</g>` +
      `<g id="nodesLayer">${steps.map((st, idx) => {
        const n = st.node, p = flowPos.get(n.id), box = measureNodeBox(n), anchorShort = st.anchor ? st.anchor.split('/').slice(-1)[0] : '';
        return `<g class="obs-node ${n.status === 'verified' ? 'verified ' : ''}${n.id === state.selectedId ? 'selected' : ''}" data-nid="${esc(n.id)}" data-ps="${idx}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})"><text class="obs-sub" y="${(-box.h / 2 - 10).toFixed(1)}">0${st.step}</text>${renderPillNodeInner(n, box)}<text class="obs-sub" y="${(box.h / 2 + 17).toFixed(1)}">${esc(anchorShort)}</text></g>`;
      }).join('')}</g></g></svg><div class="edge-tip" id="edgeTip"></div><div class="trace-bar" id="traceBar"></div>` +
      `<div class="canvas-hud"><button class="hud-btn" id="zOut">−</button><span class="hud-btn" id="zPct" style="cursor:default;font-family:var(--font-mono)">${Math.round(cam.scale * 100)}%</span><button class="hud-btn" id="zIn">+</button><span class="hud-sep"></span><button class="hud-btn" id="fitB" title="${esc(t('fitTitle'))}">${esc(t('fit'))}</button></div></div>`;

    const chipsEl = document.getElementById('flowChips');
    if (chipsEl) {
      chipsEl.addEventListener('wheel', (e) => {
        if (chipsEl.scrollWidth > chipsEl.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          chipsEl.scrollLeft += e.deltaY;
        }
      }, { passive: false });
      chipsEl.querySelector('.flow-chip.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    stage.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', () => { stopTrace(); state.activeFlowId = b.getAttribute('data-pf'); selectNode(state.activeFlowId, true, { animate: false }); renderStage(true); }));
    document.getElementById('traceBtn')?.addEventListener('click', toggleFlowTrace);
    bindCanvasInteractions(true);
    if (refit) fitCanvasToWorld(false, false);
  }

  function stopTrace(keepCaption = false) {
    if (state.traceTimer) { clearInterval(state.traceTimer); state.traceTimer = null; }
    const btn = document.getElementById('traceBtn');
    if (btn) btn.innerHTML = `${ic('play', 'ic-sm')}<span>${esc(t('playTrace'))}</span>`;
    if (keepCaption) return;
    state.traceStepIdx = -1;
    document.getElementById('traceBar')?.classList.remove('show');
    document.querySelectorAll('.trace-active').forEach((el) => el.classList.remove('trace-active'));
    document.querySelectorAll('.trace-now').forEach((el) => el.classList.remove('trace-now'));
  }

  function showFlowStep(idx, stepsOpt) {
    const steps = stepsOpt || getFlowPipelineData(state.activeFlowId).steps;
    if (!steps.length) return;
    const clamped = Math.max(0, Math.min(steps.length - 1, idx));
    state.traceStepIdx = clamped;
    const st = steps[clamped];
    document.querySelectorAll('[data-ps]').forEach((el) => el.classList.toggle('trace-active', Number(el.getAttribute('data-ps')) === clamped));
    document.querySelectorAll('[data-pe]').forEach((el) => el.classList.toggle('trace-now', Number(el.getAttribute('data-pe')) === clamped - 1));
    const bar = document.getElementById('traceBar');
    if (bar && st) {
      const anchorHtml = st.anchor ? `<div class="trace-anchor">${formatInline(`\`${st.anchor}\``)}</div>` : '';
      bar.innerHTML =
        `<div class="trace-hdr"><div class="trace-title-g"><span class="trace-step-badge">${clamped + 1} / ${steps.length}</span><strong>0${st.step}. ${esc(st.node.title)}</strong></div>` +
        `<div class="trace-ctrls"><button class="trace-ctrl-btn" id="tracePrev" ${clamped <= 0 ? 'disabled' : ''} title="Previous step (←)">‹</button><button class="trace-ctrl-btn" id="traceNext" ${clamped >= steps.length - 1 ? 'disabled' : ''} title="Next step (→)">›</button><button class="trace-ctrl-btn" id="traceClose" title="Close (Esc)">×</button></div></div>` +
        anchorHtml +
        `<div class="trace-desc">${formatInline(st.desc)}</div>`;
      bar.classList.add('show');
      bar.querySelector('#tracePrev')?.addEventListener('click', () => { stopTrace(true); showFlowStep(clamped - 1, steps); });
      bar.querySelector('#traceNext')?.addEventListener('click', () => { stopTrace(true); showFlowStep(clamped + 1, steps); });
      bar.querySelector('#traceClose')?.addEventListener('click', () => stopTrace(false));
      bar.querySelectorAll('[data-jn]').forEach((btn) => btn.addEventListener('click', () => { const tid = btn.getAttribute('data-jn'); if (tid) selectNode(tid, true); }));
    }
    selectNode(st.node.id, false, { focusDuration: 420 });
  }

  function stepFlowBy(delta) {
    if (state.view !== 'flow') return;
    const { steps } = getFlowPipelineData(state.activeFlowId);
    if (!steps.length) return;
    stopTrace(true);
    const nextIdx = state.traceStepIdx < 0 ? (delta > 0 ? 0 : steps.length - 1) : state.traceStepIdx + delta;
    showFlowStep(nextIdx, steps);
  }

  function toggleFlowTrace() {
    if (state.view !== 'flow') switchView('flow');
    if (state.traceTimer) { stopTrace(false); return; }
    const { steps } = getFlowPipelineData(state.activeFlowId);
    if (!steps.length) return;
    const TRACE_INTERVAL_MS = 2800;
    const btn = document.getElementById('traceBtn');
    if (btn) btn.innerHTML = `${ic('stop', 'ic-sm')}<span>${esc(t('stopTrace'))}</span>`;
    const startIdx = state.traceStepIdx >= 0 && state.traceStepIdx < steps.length - 1 ? state.traceStepIdx : 0;
    showFlowStep(startIdx, steps);
    if (steps.length <= 1) { stopTrace(true); return; }
    state.traceTimer = setInterval(() => {
      if (state.traceStepIdx + 1 >= steps.length) {
        stopTrace(true);
        return;
      }
      showFlowStep(state.traceStepIdx + 1, steps);
    }, TRACE_INTERVAL_MS);
  }

  function renderLinearList(stage) {
    const list = (DATA.nodes || []).filter((n) => n.type !== 'architecture' && state.enabledTypes.has(n.type));
    const groups = state.listGroupBy === 'layer'
      ? getProfileLanes().map((lane) => ({ label: lane[state.lang], items: list.filter((n) => n._layer === lane.id) }))
      : ['flow', 'module', 'schema', 'infra', 'pipeline', 'concept'].map((tp) => ({ label: typeLabel(tp), items: list.filter((n) => n.type === tp) }));
    stage.innerHTML =
      `<div class="subbar"><div class="subbar-g"><button class="chip ${state.listGroupBy === 'type' ? 'active' : ''}" data-lg="type">Type</button><button class="chip ${state.listGroupBy === 'layer' ? 'active' : ''}" data-lg="layer">Layer</button></div><div class="subbar-g" style="color:var(--ink-3);font-size:12px">J/K · Space</div></div>` +
      `<div class="list-view">${groups.filter((g) => g.items.length).map((g) =>
        `<div><div class="list-hdr"><span>${esc(g.label)}</span><span style="font-family:var(--font-mono)">${g.items.length}</span></div><div class="list-rows">${g.items.map((n) =>
          `<div class="list-row ${n.id === state.selectedId ? 'selected' : ''}" data-ln="${esc(n.id)}"><span>${nodeDotHtml(n)}</span><span class="row-type">${esc(typeCode(n.type))}</span><span class="row-title">${esc(n.title)}</span><span>${n.stale ? '<span class="pill stale">stale</span>' : (n.generatedBy === 'bootstrap' ? '<span class="pill">auto</span>' : '')}</span><span class="row-mono">${(n.sourceFiles || []).length} files</span><span class="row-mono" style="text-align:right">${(n._inEdges || []).length}→${(n._outEdges || []).length}</span></div>`
        ).join('')}</div></div>`
      ).join('')}</div>`;
    stage.querySelectorAll('[data-lg]').forEach((b) => b.addEventListener('click', () => { state.listGroupBy = b.getAttribute('data-lg'); renderStage(false); }));
    stage.querySelectorAll('[data-ln]').forEach((r) => {
      r.addEventListener('click', () => { selectNode(r.getAttribute('data-ln'), true); stage.querySelectorAll('.list-row').forEach((x) => x.classList.toggle('selected', x === r)); });
      r.addEventListener('dblclick', () => { selectNode(r.getAttribute('data-ln'), false); openDocsView(); });
    });
  }

  function renderCoverageMatrix(stage) {
    const allNodes = (DATA.nodes || []).filter((n) => n.type !== 'architecture');
    const types = ['flow', 'module', 'schema', 'infra', 'pipeline', 'concept'].filter((tp) => allNodes.some((n) => n.type === tp));
    stage.innerHTML =
      `<div class="page-wrap"><h1 class="page-h1">${esc(t('matrix'))}</h1><div class="md-table-wrap"><table class="matrix-table"><thead><tr><th style="text-align:left">Layer</th>${types.map((tp) => `<th>${esc(typeLabel(tp))}</th>`).join('')}<th>Total</th></tr></thead><tbody>${getProfileLanes().map((lane) => {
        const row = allNodes.filter((n) => n._layer === lane.id);
        if (!row.length) return '';
        return `<tr><td style="text-align:left;font-weight:500;color:var(--ink-2)">${esc(lane[state.lang])}</td>${types.map((tp) => {
          const cell = row.filter((n) => n.type === tp);
          return `<td>${cell.length ? `<button class="mx-btn" data-mxt="${tp}"><strong>${cell.length}</strong></button>` : '<span style="color:var(--ink-4)">—</span>'}</td>`;
        }).join('')}<td style="font-family:var(--font-mono);color:var(--ink-2)">${row.length}</td></tr>`;
      }).join('')}</tbody></table></div></div>`;
    stage.querySelectorAll('[data-mxt]').forEach((b) => b.addEventListener('click', () => { state.enabledTypes = new Set([b.getAttribute('data-mxt')]); switchView('ontology'); }));
  }

  function bindScrollProgress(scrollEl, fillEl) {
    if (!scrollEl || !fillEl) return;
    const update = () => {
      const max = scrollEl.scrollHeight - scrollEl.clientHeight;
      fillEl.style.width = `${max > 4 ? Math.min(100, Math.max(0, (scrollEl.scrollTop / max) * 100)).toFixed(1) : '0'}%`;
    };
    scrollEl.addEventListener('scroll', update, { passive: true });
    requestAnimationFrame(update);
  }

  function collectNodeConcepts(n) {
    const out = [];
    const seen = new Set();
    for (const c of n.concepts || []) {
      const targetId = c.link ? keyLookup.get(String(c.link).trim().toLowerCase()) : '';
      const target = targetId ? nodeById.get(targetId) : null;
      const key = (target ? target.id : (c.term || c.detail)).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        term: c.term || (target ? target.title : ''),
        detail: c.detail || (target ? target.summary : ''),
        targetId: target ? target.id : '',
      });
    }
    const linked = [...(n._outEdges || []), ...(n._inEdges || [])];
    for (const e of linked) {
      const otherId = e.source === n.id ? e.target : e.source;
      const other = nodeById.get(otherId);
      if (!other || other.type !== 'concept') continue;
      const key = other.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        term: other.title,
        detail: other.summary || e.contract || '',
        targetId: other.id,
      });
    }
    return out;
  }

  function renderBriefingHtml(n) {
    const inEdges = n._inEdges || [], outEdges = n._outEdges || [];
    const filesHtml = (n.sourceFiles || []).length
      ? `<div class="brief-files">${n.sourceFiles.map((f) => codeRefHtml(f)).join('')}</div>`
      : '';
    const csItems = collectNodeConcepts(n);
    const csHtml = csItems.length
      ? `<div class="cs-block"><div class="sec-title" style="margin-bottom:4px"><span>${esc(t('csTitle'))}</span><span style="font-family:var(--font-mono);font-weight:400">${csItems.length}</span></div><div class="cs-list">${csItems.map((c) => `<div class="cs-item">${c.term ? (c.targetId ? `<button class="cs-term-btn" data-jn="${esc(c.targetId)}">${esc(c.term)}</button>` : `<div class="cs-term">${esc(c.term)}</div>`) : ''}${c.detail ? `<div class="cs-detail">${formatInline(c.detail)}</div>` : ''}</div>`).join('')}</div></div>`
      : '';
    return `<div class="brief-box"><div class="sec-title" style="margin-bottom:2px"><span>${esc(t('briefTitle'))}</span><span style="font-family:var(--font-mono);font-weight:400">${inEdges.length} IN · ${outEdges.length} OUT${(n.sourceFiles || []).length ? ` · ${n.sourceFiles.length} files` : ''}</span></div>${n.summary ? `<div class="brief-summary">${formatInline(n.summary)}</div>` : ''}${filesHtml}</div>${csHtml}`;
  }

  function renderDocsReader(stage) {
    const n = nodeById.get(state.selectedId) || archNode || (DATA.nodes || [])[0];
    if (!n) { stage.innerHTML = ''; return; }
    stage.innerHTML =
      '<div class="read-prog"><div class="read-prog-fill" id="docsReadProg"></div></div>' +
      `<div class="page-wrap"><div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;margin-bottom:18px;border-bottom:1px solid var(--border)"><button class="tb-btn" id="docsBack">${ic('arrowL', 'ic-sm')}${esc(t('backToGraph'))}</button><span style="font-family:var(--font-mono);font-size:12px;color:var(--ink-3)">${esc(typeCode(n.type))} · ${esc(n.relPath || '')}</span></div>` +
      `<h1 class="page-h1" style="font-size:22px;margin-bottom:14px">${esc(n.title)}</h1><div style="display:flex;flex-direction:column;gap:14px;margin-bottom:18px">${renderBriefingHtml(n)}</div>${n.type === 'schema' ? renderSchemaErdSvg(n) : ''}${n.type === 'pipeline' ? renderPipelineTrackHtml(n) : ''}<div class="md-doc">${renderMarkdown(n.autoMarkdown)}</div></div>`;
    document.getElementById('docsBack')?.addEventListener('click', () => (state.backStack.length ? goBack() : switchView('ontology')));
    stage.querySelectorAll('[data-jn]').forEach((b) => b.addEventListener('click', () => selectNode(b.getAttribute('data-jn'), true)));
    bindErdInteractions(stage);
    bindScrollProgress(stage.querySelector('.page-wrap'), document.getElementById('docsReadProg'));
  }

  /* Read-Only 50:50 Reading Pane */
  function renderEdgeInspector(edge) {
    const insp = document.getElementById('inspector');
    const src = nodeById.get(edge.source), tgt = nodeById.get(edge.target);
    if (!src || !tgt) return;
    insp.innerHTML =
      `<div class="insp-hdr"><div class="insp-top"><span style="font-family:var(--font-mono);font-size:12px;color:var(--ink-3)">${esc(t('edgeViewTitle'))}</span><button class="tb-btn" id="closeEdgeBtn" style="height:24px">Esc</button></div><h2 class="insp-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>${esc(src.title)}</span><span style="color:var(--ink-3)">→</span><span>${esc(tgt.title)}</span></h2></div>` +
      '<div class="read-prog"><div class="read-prog-fill" id="inspReadProg"></div></div>' +
      `<div class="insp-body"><div><div class="sec-title">${esc(state.lang === 'ko' ? '연결 설명 & 전달 계약' : 'Contract & Purpose')}</div><div class="contract-box">${formatInline(edge.contract || t('edgeNoDetail'))}</div></div>` +
      (edge.anchor ? `<div><div class="sec-title">${esc(state.lang === 'ko' ? '호출 코드 위치' : 'Code Anchor')}</div>${codeRefHtml(edge.anchor.split(':')[0], edge.anchor.split(':')[1] || '', '', edge.anchor)}</div>` : '') +
      (edge.failure ? `<div><div class="sec-title">${esc(state.lang === 'ko' ? '실패 시 전파' : 'Failure Mode')}</div><div class="conn-fail" style="font-size:12.5px">${formatInline(edge.failure)}</div></div>` : '') +
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">` +
        `<div class="conn-card"><div class="sec-title" style="margin-bottom:4px">CALLER</div><button class="conn-target" data-jn="${esc(src.id)}">${nodeDotHtml(src)}${esc(src.title)}</button><div class="conn-desc">${formatInline(src.summary)}</div></div>` +
        `<div class="conn-card"><div class="sec-title" style="margin-bottom:4px">TARGET</div><button class="conn-target" data-jn="${esc(tgt.id)}">${nodeDotHtml(tgt)}${esc(tgt.title)}</button><div class="conn-desc">${formatInline(tgt.summary)}</div></div>` +
      '</div></div>';
    document.getElementById('closeEdgeBtn')?.addEventListener('click', () => { state.selectedEdgeKey = null; updateHighlightInPlace(); renderChrome(); renderInspector(); });
    insp.querySelectorAll('[data-jn]').forEach((b) => b.addEventListener('click', () => selectNode(b.getAttribute('data-jn'), true)));
    bindScrollProgress(insp.querySelector('.insp-body'), document.getElementById('inspReadProg'));
  }

  function renderInspector() {
    const insp = document.getElementById('inspector');
    if (state.selectedEdgeKey) {
      const edge = edgeList.find((e) => e.key === state.selectedEdgeKey);
      if (edge) { renderEdgeInspector(edge); return; }
    }
    const n = nodeById.get(state.selectedId) || archNode || (DATA.nodes || [])[0];
    if (!n) { insp.innerHTML = '<div class="insp-body"><div style="color:var(--ink-3)">Select a node or edge to inspect.</div></div>'; return; }
    const inEdges = n._inEdges || [], outEdges = n._outEdges || [];
    const renderConnCard = (e, targetId, dirCls, dirLbl) => {
      const m = nodeById.get(targetId);
      if (!m) return '';
      return `<div class="conn-card"><div class="conn-head"><button class="conn-target" data-jn="${esc(m.id)}">${nodeDotHtml(m)}<span>${esc(m.title)}</span></button><span class="conn-dir ${dirCls}">${dirLbl}</span></div><div class="conn-desc">${formatInline(e.contract || m.summary)}</div>${e.failure ? `<div class="conn-fail">${formatInline(e.failure)}</div>` : ''}</div>`;
    };
    const connCardsHtml = [...inEdges.map((e) => renderConnCard(e, e.source, 'in', '← IN')), ...outEdges.map((e) => renderConnCard(e, e.target, 'out', '→ OUT'))].filter(Boolean).join('');
    const briefBoxHtml = renderBriefingHtml(n);

    insp.innerHTML =
      `<div class="insp-hdr"><div class="insp-top"><div style="display:flex;align-items:center;gap:6px">${nodeDotHtml(n)}<span style="font-family:var(--font-mono);font-size:12px;color:var(--ink-3)">${esc(typeCode(n.type))} · ${esc(n._layer || '')}</span>${n.stale ? '<span class="pill stale">stale</span>' : ''}${n.generatedBy === 'bootstrap' ? '<span class="pill">auto</span>' : ''}</div>` +
      `<div class="insp-actions">${n.type === 'flow' ? `<button class="tb-btn" id="openFlowBtn" style="height:24px"><span>Flow</span><span class="kbd">2</span></button>` : ''}<button class="tb-btn" id="expDocs" style="height:24px"><span>${esc(t('expandDocs'))}</span><span class="kbd">␣</span></button></div></div><h2 class="insp-title">${esc(n.title)}</h2></div>` +
      '<div class="read-prog"><div class="read-prog-fill" id="inspReadProg"></div></div>' +
      `<div class="insp-body">${briefBoxHtml}${n.type === 'schema' ? renderSchemaErdSvg(n) : ''}${n.type === 'pipeline' ? renderPipelineTrackHtml(n) : ''}<div class="md-doc">${renderMarkdown(n.autoMarkdown)}</div><div><div class="sec-title"><span>${esc(t('connSection'))} (${inEdges.length + outEdges.length})</span></div>${connCardsHtml ? `<div class="conn-list">${connCardsHtml}</div>` : `<div style="font-size:12px;color:var(--ink-3)">${esc(t('noConn'))}</div>`}</div></div>`;

    document.getElementById('expDocs')?.addEventListener('click', openDocsView);
    document.getElementById('openFlowBtn')?.addEventListener('click', () => { state.activeFlowId = n.id; switchView('flow'); });
    insp.querySelectorAll('[data-jn]').forEach((b) => b.addEventListener('click', () => selectNode(b.getAttribute('data-jn'), true)));
    bindErdInteractions(insp);
    bindScrollProgress(insp.querySelector('.insp-body'), document.getElementById('inspReadProg'));
  }

  /* SSE Live Auto-Sync */
  function connectLiveEvents() {
    if (!DATA.liveApi || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource('/api/events');
      es.addEventListener('update', async () => {
        try {
          const res = await fetch('/api/dataset', { cache: 'no-store' });
          if (res.ok) { applyDataset(await res.json()); renderAll(false); }
        } catch {}
      });
    } catch {}
  }

  /* Camera Pan / Zoom / Smooth Linear Focus Animation */
  let camAnimRaf = 0;
  function cancelCameraAnim() {
    if (camAnimRaf) { cancelAnimationFrame(camAnimRaf); camAnimRaf = 0; }
  }

  function applyCamera() {
    const w = document.getElementById('ontoWorld');
    if (w) w.setAttribute('transform', `translate(${cam.x.toFixed(1)},${cam.y.toFixed(1)}) scale(${cam.scale.toFixed(3)})`);
    const z = document.getElementById('zPct');
    if (z) z.textContent = `${Math.round(cam.scale * 100)}%`;
  }

  function animateCameraTo(tx, ty, ts, duration = 280) {
    cancelCameraAnim();
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || duration <= 0 || (Math.abs(cam.x - tx) < 0.5 && Math.abs(cam.y - ty) < 0.5 && Math.abs(cam.scale - ts) < 0.002)) {
      cam.x = tx; cam.y = ty; cam.scale = ts;
      applyCamera();
      return;
    }
    const sx = cam.x, sy = cam.y, ss = cam.scale;
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      // Crisp cubic ease-out deceleration (Linear-style motion, zero overshoot)
      const e = 1 - Math.pow(1 - p, 3);
      cam.x = sx + (tx - sx) * e;
      cam.y = sy + (ty - sy) * e;
      cam.scale = ss + (ts - ss) * e;
      applyCamera();
      if (p < 1) camAnimRaf = requestAnimationFrame(tick);
      else camAnimRaf = 0;
    };
    camAnimRaf = requestAnimationFrame(tick);
  }

  function getSafeCanvasViewport(isFlow = state.view === 'flow') {
    const wrap = document.getElementById('canvasWrap');
    if (!wrap) return null;
    const r = wrap.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return null;

    // Account for right reading pane so focused flows never hide behind it.
    const insp = document.getElementById('inspector');
    const inspR = insp && !insp.classList.contains('collapsed') ? insp.getBoundingClientRect() : null;

    const visLeft = 0;
    const visRight = Math.min(r.width, (inspR && inspR.width > 1 ? inspR.left : window.innerWidth) - r.left);
    const rawW = Math.max(120, visRight - visLeft);
    const padX = Math.min(44, Math.max(24, rawW * 0.05));
    const padTop = isFlow ? 92 : 62;
    const padBottom = isFlow ? 104 : 68;

    const left = visLeft + padX;
    const right = Math.max(left + 80, visRight - padX);
    const top = padTop;
    const bottom = Math.max(top + 80, r.height - padBottom);
    const availW = right - left;
    const availH = bottom - top;
    return { r, left, right, top, bottom, availW, availH, cx: (left + right) / 2, cy: (top + bottom) / 2 };
  }

  function focusNodeOnCanvas(nodeId, animate = true, duration = 320) {
    if (!nodeId) return;
    const isFlow = state.view === 'flow';
    const posMap = isFlow ? flowPos : state.view === 'ontology' ? obsPos : null;
    if (!posMap || !posMap.has(nodeId)) return;
    const vp = getSafeCanvasViewport(isFlow);
    if (!vp) return;

    // Fit the whole connected flow/neighborhood (not just the single clicked node) so nothing clips off-screen.
    const groupIds = new Set([nodeId]);
    if (isFlow) {
      const { steps } = getFlowPipelineData(state.activeFlowId);
      const idx = steps.findIndex((st) => st.node.id === nodeId);
      if (idx >= 0) {
        if (idx > 0 && posMap.has(steps[idx - 1].node.id)) groupIds.add(steps[idx - 1].node.id);
        if (idx + 1 < steps.length && posMap.has(steps[idx + 1].node.id)) groupIds.add(steps[idx + 1].node.id);
      }
    } else {
      const visIds = new Set(visibleGraphNodes().map((n) => n.id));
      const nbrs = [];
      for (const e of edgeList) {
        if (!visIds.has(e.source) || !visIds.has(e.target)) continue;
        if (e.source === nodeId && posMap.has(e.target)) nbrs.push(e.target);
        else if (e.target === nodeId && posMap.has(e.source)) nbrs.push(e.source);
      }
      // On large graphs, fitting a 20-neighbor hub zooms way out to unreadable tiny text; focus calmly on the hub itself.
      if (nbrs.length <= 10) {
        for (const nid of nbrs) groupIds.add(nid);
      }
    }

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const extraY = isFlow ? 24 : 0;
    for (const id of groupIds) {
      const p = posMap.get(id);
      if (!p) continue;
      const n = nodeById.get(id);
      const box = n ? measureNodeBox(n) : { w: 180, h: 48 };
      const hw = box.w / 2, hh = box.h / 2 + extraY;
      if (p.x - hw < x0) x0 = p.x - hw;
      if (p.y - hh < y0) y0 = p.y - hh;
      if (p.x + hw > x1) x1 = p.x + hw;
      if (p.y + hh > y1) y1 = p.y + hh;
    }
    if (!Number.isFinite(x0)) return;

    const pad = groupIds.size > 1 ? 48 : 80;
    const bw = Math.max(220, x1 - x0 + pad);
    const bh = Math.max(140, y1 - y0 + pad);
    const maxScale = isFlow ? 1.12 : 1.08;
    const ts = Math.max(0.24, Math.min(maxScale, Math.min(vp.availW / bw, vp.availH / bh)));
    const tx = vp.cx - ((x0 + x1) / 2) * ts;
    const ty = vp.cy - ((y0 + y1) / 2) * ts;
    if (animate) animateCameraTo(tx, ty, ts, duration);
    else { cancelCameraAnim(); cam.x = tx; cam.y = ty; cam.scale = ts; applyCamera(); }
  }

  function focusEdgeOnCanvas(edgeKey, animate = true, duration = 300) {
    if (!edgeKey || (state.view !== 'ontology' && state.view !== 'flow')) return;
    const edge = edgeList.find((e) => e.key === edgeKey);
    if (!edge) return;
    const isFlow = state.view === 'flow';
    const posMap = isFlow ? flowPos : obsPos;
    const a = posMap.get(edge.source), b = posMap.get(edge.target);
    const vp = getSafeCanvasViewport(isFlow);
    if (!a || !b || !vp) return;
    const aBox = measureNodeBox(nodeById.get(edge.source) || { title: '' });
    const bBox = measureNodeBox(nodeById.get(edge.target) || { title: '' });
    const x0 = Math.min(a.x - aBox.w / 2, b.x - bBox.w / 2);
    const x1 = Math.max(a.x + aBox.w / 2, b.x + bBox.w / 2);
    const y0 = Math.min(a.y - aBox.h / 2, b.y - bBox.h / 2);
    const y1 = Math.max(a.y + aBox.h / 2, b.y + bBox.h / 2);
    const bw = Math.max(220, x1 - x0 + 64), bh = Math.max(140, y1 - y0 + 64);
    const ts = Math.max(0.35, Math.min(1.12, Math.min(vp.availW / bw, vp.availH / bh)));
    const tx = vp.cx - ((x0 + x1) / 2) * ts;
    const ty = vp.cy - ((y0 + y1) / 2) * ts;
    if (animate) animateCameraTo(tx, ty, ts, duration);
    else { cancelCameraAnim(); cam.x = tx; cam.y = ty; cam.scale = ts; applyCamera(); }
  }

  function fitCanvasToWorld(focusSel = false, animate = false) {
    const isFlow = state.view === 'flow';
    const vp = getSafeCanvasViewport(isFlow);
    if (!vp) return;
    if (focusSel && state.selectedId) {
      focusNodeOnCanvas(state.selectedId, animate);
      return;
    }
    const items = [];
    if (state.view === 'ontology') {
      visibleGraphNodes().forEach((n) => {
        const p = obsPos.get(n.id);
        if (p) items.push({ p, box: measureNodeBox(n) });
      });
    } else if (isFlow) {
      for (const [id, p] of flowPos.entries()) {
        const n = nodeById.get(id);
        items.push({ p, box: n ? measureNodeBox(n) : { w: 180, h: 48 } });
      }
    }
    if (!items.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { p, box } of items) {
      const hw = box.w / 2, hh = box.h / 2;
      if (p.x - hw < x0) x0 = p.x - hw;
      if (p.y - hh < y0) y0 = p.y - hh;
      if (p.x + hw > x1) x1 = p.x + hw;
      if (p.y + hh > y1) y1 = p.y + hh;
    }
    if (state.view === 'ontology' && activeLaneGuides.length) {
      y0 -= 54;
      y1 += 24;
      x0 -= 26;
      x1 += 26;
    }
    const bw = Math.max(220, x1 - x0 + 48), bh = Math.max(160, y1 - y0 + 48);
    const ts = Math.max(0.22, Math.min(1.35, Math.min(vp.availW / bw, vp.availH / bh)));
    const tx = vp.cx - ((x0 + x1) / 2) * ts;
    const ty = vp.cy - ((y0 + y1) / 2) * ts;
    if (animate) animateCameraTo(tx, ty, ts, 280);
    else { cancelCameraAnim(); cam.x = tx; cam.y = ty; cam.scale = ts; applyCamera(); }
  }

  function refocusAfterLayoutChange(animate = true) {
    if (state.view !== 'ontology' && state.view !== 'flow') return;
    requestAnimationFrame(() => {
      if (state.selectedId) focusNodeOnCanvas(state.selectedId, animate, 220);
      else if (state.selectedEdgeKey) focusEdgeOnCanvas(state.selectedEdgeKey, animate, 220);
      else fitCanvasToWorld(false, animate);
    });
  }

  function bindCanvasInteractions(isFlow) {
    const wrap = document.getElementById('canvasWrap'), tip = document.getElementById('edgeTip');
    if (!wrap) return;
    let drag = null, moved = false, lastId = null, lastAt = 0;

    wrap.addEventListener('wheel', (e) => {
      e.preventDefault();
      cancelCameraAnim();
      const r = wrap.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const ns = Math.max(0.22, Math.min(2.4, cam.scale * (e.deltaY > 0 ? 0.91 : 1.09)));
      cam.x = mx - (mx - cam.x) * (ns / cam.scale);
      cam.y = my - (my - cam.y) * (ns / cam.scale);
      cam.scale = ns;
      applyCamera();
    }, { passive: false });

    wrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.canvas-hud,.trace-bar,.canvas-legend')) return;
      cancelCameraAnim();
      moved = false;
      const ng = e.target.closest('.obs-node'), eg = e.target.closest('.obs-edge-g');
      if (ng) {
        drag = { type: 'node', id: ng.getAttribute('data-nid'), sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y };
      } else if (eg) {
        drag = { type: 'edge', key: eg.getAttribute('data-ekey'), sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y };
      } else {
        drag = { type: 'canvas', sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y };
        wrap.classList.add('panning');
      }
      try { wrap.setPointerCapture(e.pointerId); } catch {}
    });

    wrap.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (Math.hypot(dx, dy) > 4) {
          moved = true;
          wrap.classList.add('panning');
        }
        if (moved) {
          // Nodes stay locked in their ontology positions; dragging anywhere pans the viewport smoothly.
          cam.x = drag.ox + dx; cam.y = drag.oy + dy;
          applyCamera();
        }
      }
      if (!drag && !isFlow) {
        const ng = e.target.closest('.obs-node');
        const nextHover = ng ? ng.getAttribute('data-nid') : null;
        if (nextHover !== state.hoveredId) {
          state.hoveredId = nextHover;
          updateHighlightInPlace();
        }
      }
      if (!drag && tip) {
        const eg = e.target.closest('.obs-edge-g'), line = eg?.querySelector('.obs-edge');
        if (eg && line && !line.classList.contains('dim')) {
          const s = nodeById.get(eg.getAttribute('data-src'))?.slug || '', tg = nodeById.get(eg.getAttribute('data-tgt'))?.slug || '';
          const c = eg.getAttribute('data-contract') || '', r = wrap.getBoundingClientRect();
          tip.textContent = `${s} → ${tg}${c ? ` · ${c}` : ''}`;
          tip.style.left = `${e.clientX - r.left + 12}px`;
          tip.style.top = `${e.clientY - r.top - 12}px`;
          tip.classList.add('show');
          return;
        }
        tip.classList.remove('show');
      }
    });

    wrap.addEventListener('pointerleave', () => {
      if (tip) tip.classList.remove('show');
      if (!isFlow && state.hoveredId) {
        state.hoveredId = null;
        updateHighlightInPlace();
      }
    });

    const endPtr = (e) => {
      if (!drag) return;
      const cur = drag; drag = null;
      wrap.classList.remove('panning');
      try { wrap.releasePointerCapture(e.pointerId); } catch {}
      if (moved) return;
      if (cur.type === 'node') {
        state.hoveredId = null;
        const now = Date.now();
        if (lastId === cur.id && now - lastAt < 320) { lastId = null; selectNode(cur.id, false); openDocsView(); }
        else { lastId = cur.id; lastAt = now; selectNode(cur.id, true); }
      } else if (cur.type === 'edge') {
        state.hoveredId = null;
        selectEdge(cur.key, true);
      } else if (cur.type === 'canvas' && !isFlow && (state.selectedId || state.selectedEdgeKey)) {
        pushSnapshot(); state.selectedId = null; state.selectedEdgeKey = null; state.hoveredId = null; syncUrlHash(true); updateHighlightInPlace(); renderChrome();
      }
    };
    wrap.addEventListener('pointerup', endPtr);
    wrap.addEventListener('pointercancel', endPtr);
    const zoomCenter = (factor) => {
      const r = wrap.getBoundingClientRect();
      const ns = Math.max(0.24, Math.min(2.2, cam.scale * factor));
      const mx = r.width / 2, my = r.height / 2;
      animateCameraTo(mx - (mx - cam.x) * (ns / cam.scale), my - (my - cam.y) * (ns / cam.scale), ns, 180);
    };
    document.getElementById('zIn')?.addEventListener('click', () => zoomCenter(1.2));
    document.getElementById('zOut')?.addEventListener('click', () => zoomCenter(0.82));
    document.getElementById('fitB')?.addEventListener('click', () => fitCanvasToWorld(false, true));
    document.getElementById('spIn')?.addEventListener('click', () => setSpread(state.spread + 0.25));
    document.getElementById('spOut')?.addEventListener('click', () => setSpread(state.spread - 0.25));
    document.getElementById('spVal')?.addEventListener('click', () => setSpread(1.0));
  }

  /* Browser History (location.hash + hashchange), ⌘K & Keyboard */
  let applyingHash = false;
  const snapshot = () => ({ view: state.view, selectedId: state.selectedId, selectedEdgeKey: state.selectedEdgeKey, activeFlowId: state.activeFlowId });
  function pushSnapshot() {
    const snap = snapshot(), top = state.backStack[state.backStack.length - 1];
    if (!top || top.view !== snap.view || top.selectedId !== snap.selectedId || top.selectedEdgeKey !== snap.selectedEdgeKey || top.activeFlowId !== snap.activeFlowId) {
      state.backStack.push(snap);
      if (state.backStack.length > 40) state.backStack.shift();
      state.fwdStack.length = 0;
    }
  }
  let lastSyncedHash = '';
  function syncUrlHash(push = true) {
    if (applyingHash) return;
    const p = new URLSearchParams();
    p.set('v', state.view);
    if (state.selectedId) p.set('n', state.selectedId);
    if (state.selectedEdgeKey) p.set('e', state.selectedEdgeKey);
    if (state.view === 'flow' && state.activeFlowId) p.set('f', state.activeFlowId);
    const next = `#${p.toString()}`;
    if (window.location.hash === next) { lastSyncedHash = next; return; }
    lastSyncedHash = next;
    try {
      if (push && window.history && typeof window.history.pushState === 'function') {
        window.history.pushState(null, '', next);
      } else if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', next);
      }
    } catch {}
  }

  function applySnapshot(snap) {
    const viewChanged = state.view !== snap.view || (snap.view === 'flow' && state.activeFlowId !== snap.activeFlowId);
    state.view = snap.view || 'ontology';
    state.selectedId = snap.selectedId && nodeById.has(snap.selectedId) ? snap.selectedId : null;
    state.selectedEdgeKey = snap.selectedEdgeKey || null;
    if (snap.activeFlowId && nodeById.has(snap.activeFlowId)) state.activeFlowId = snap.activeFlowId;
    if (viewChanged) { renderAll(state.view === 'ontology' || state.view === 'flow'); }
    else {
      renderChrome();
      renderInspector();
      if (state.view === 'ontology') {
        updateHighlightInPlace();
        if (state.selectedId) focusNodeOnCanvas(state.selectedId, true);
        else if (state.selectedEdgeKey) focusEdgeOnCanvas(state.selectedEdgeKey, true);
      } else if (state.view === 'flow') {
        document.querySelectorAll('.obs-node').forEach((el) => el.classList.toggle('selected', el.getAttribute('data-nid') === state.selectedId));
        if (state.selectedId) focusNodeOnCanvas(state.selectedId, true);
      } else if (state.view === 'list') document.querySelectorAll('.list-row').forEach((r) => r.classList.toggle('selected', r.getAttribute('data-ln') === state.selectedId));
      else renderStage(false);
    }
  }

  function selectNode(id, pushHist = true, opts = {}) {
    if (!id || !nodeById.has(id)) return;
    if (pushHist && (state.selectedId !== id || state.selectedEdgeKey)) pushSnapshot();
    state.selectedId = id;
    state.selectedEdgeKey = null;
    state.recentIds = [id, ...state.recentIds.filter((x) => x !== id)].slice(0, 6);
    if (pushHist) syncUrlHash(true);
    renderChrome();
    renderInspector();
    if (state.view === 'ontology') {
      updateHighlightInPlace();
      if (opts.animate !== false) focusNodeOnCanvas(id, true, opts.focusDuration || 300);
    } else if (state.view === 'flow') {
      document.querySelectorAll('.obs-node').forEach((el) => el.classList.toggle('selected', el.getAttribute('data-nid') === id));
      if (opts.animate !== false) focusNodeOnCanvas(id, true, opts.focusDuration || 300);
    } else if (state.view === 'docs') renderStage(false);
  }

  function selectEdge(edgeKey, pushHist = true) {
    if (!edgeKey) return;
    if (pushHist && state.selectedEdgeKey !== edgeKey) pushSnapshot();
    state.selectedEdgeKey = edgeKey;
    state.selectedId = null;
    state.inspCollapsed = false;
    if (pushHist) syncUrlHash(true);
    renderChrome();
    renderInspector();
    updateHighlightInPlace();
    focusEdgeOnCanvas(edgeKey, true, 300);
  }

  function switchView(nextView, pushHist = true) {
    stopTrace();
    cancelCameraAnim();
    if (pushHist && state.view !== nextView) pushSnapshot();
    if (state.view !== 'docs') state.prevView = state.view;
    state.view = nextView;
    if (pushHist) syncUrlHash(true);
    renderAll(nextView === 'ontology' || nextView === 'flow');
  }

  function openDocsView() {
    if (state.view === 'docs') return;
    pushSnapshot();
    state.prevView = state.view;
    state.view = 'docs';
    syncUrlHash(true);
    renderAll(false);
  }

  function goBack() {
    if (!state.backStack.length) { if (state.view === 'docs') switchView(state.prevView || 'ontology', false); return; }
    state.fwdStack.push(snapshot());
    applySnapshot(state.backStack.pop());
    syncUrlHash(false);
  }

  function goForward() {
    if (!state.fwdStack.length) return;
    state.backStack.push(snapshot());
    applySnapshot(state.fwdStack.pop());
    syncUrlHash(false);
  }

  const handleBrowserNav = () => {
    const curHash = window.location.hash;
    if (!curHash || curHash === lastSyncedHash) return;
    lastSyncedHash = curHash;
    const raw = curHash.replace(/^#/, '');
    if (!raw) return;
    applyingHash = true;
    try {
      const p = new URLSearchParams(raw);
      applySnapshot({ view: p.get('v') || 'ontology', selectedId: p.get('n') || null, selectedEdgeKey: p.get('e') || null, activeFlowId: p.get('f') || state.activeFlowId });
    } finally { applyingHash = false; }
  };
  window.addEventListener('hashchange', handleBrowserNav);
  window.addEventListener('popstate', handleBrowserNav);

  function renderAll(refit = false) { renderChrome(); renderStage(refit); renderInspector(); }

  /* ⌘K Command Palette */
  function openCmd() {
    state.cmdOpen = true; state.cmdIndex = 0;
    document.getElementById('cmdBackdrop').classList.add('open');
    const inp = document.getElementById('cmdInput');
    inp.value = ''; updateCmd(''); inp.focus();
  }
  function closeCmd() { state.cmdOpen = false; document.getElementById('cmdBackdrop').classList.remove('open'); }
  function updateCmd(q) {
    const needle = String(q || '').trim().toLowerCase();
    const items = [];
    if (!needle && state.recentIds.length) {
      state.recentIds.forEach((id) => {
        const n = nodeById.get(id);
        if (n) items.push({ label: n.title, meta: `Recent · ${typeCode(n.type)}`, run: () => selectNode(n.id, true) });
      });
    }
    (DATA.nodes || []).forEach((n) => {
      const hay = `${n.title} ${n.slug} ${n.summary} ${(n.tags || []).join(' ')} ${(n.sourceFiles || []).join(' ')}`.toLowerCase();
      if (!needle || hay.includes(needle)) {
        items.push({
          label: n.title,
          meta: `${typeCode(n.type)} · ${n._layer}`,
          run: () => {
            selectNode(n.id, true);
            if (n.type === 'architecture') openDocsView();
            else { switchView('ontology'); requestAnimationFrame(() => focusNodeOnCanvas(n.id, true, 300)); }
          },
        });
      }
    });
    state.cmdItems = items.slice(0, 20);
    state.cmdIndex = Math.min(state.cmdIndex, Math.max(0, state.cmdItems.length - 1));
    const list = document.getElementById('cmdList');
    list.innerHTML = state.cmdItems.map((it, i) => `<div class="cmd-item ${i === state.cmdIndex ? 'active' : ''}" data-ci="${i}"><span>${esc(it.label)}</span><span style="font-family:var(--font-mono);font-size:11px;color:var(--ink-3)">${esc(it.meta)}</span></div>`).join('');
    document.getElementById('cmdCount').textContent = `${state.cmdItems.length} results`;
    list.querySelectorAll('[data-ci]').forEach((el) => el.addEventListener('click', () => { const it = state.cmdItems[Number(el.getAttribute('data-ci'))]; closeCmd(); if (it) it.run(); }));
  }

  function isEditableElement(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
  }

  /* Global Wiring */
  document.getElementById('toggleInspBtn').addEventListener('click', () => { state.inspCollapsed = !state.inspCollapsed; renderChrome(); refocusAfterLayoutChange(true); });
  document.getElementById('histBackBtn').addEventListener('click', goBack);
  document.getElementById('histFwdBtn').addEventListener('click', goForward);
  document.getElementById('cmdBtn').addEventListener('click', openCmd);
  document.getElementById('cmdBackdrop').addEventListener('click', (e) => { if (e.target.id === 'cmdBackdrop') closeCmd(); });
  document.getElementById('cmdInput').addEventListener('input', (e) => { state.cmdIndex = 0; updateCmd(e.target.value); });
  document.getElementById('langBtn').addEventListener('click', () => { state.lang = state.lang === 'ko' ? 'en' : 'ko'; renderAll(false); });
  document.getElementById('openDeskFromBanner').addEventListener('click', () => { state.statusFilter = 'stale'; switchView('ontology'); });
  document.getElementById('dismissBanner').addEventListener('click', () => { state.bannerDismissed = true; renderChrome(); refocusAfterLayoutChange(true); });
  document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => switchView(b.getAttribute('data-view'))));

  const sp = document.getElementById('splitter');
  sp.addEventListener('pointerdown', () => {
    sp.classList.add('dragging');
    const mv = (ev) => {
      document.documentElement.style.setProperty('--insp-w', `${Math.max(320, Math.min(window.innerWidth * 0.72, window.innerWidth - ev.clientX))}px`);
      refocusAfterLayoutChange(false);
    };
    const up = () => { sp.classList.remove('dragging'); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => refocusAfterLayoutChange(false), 60);
  });

  /* Source Code Preview Modal (liveApi: fetches /api/file locally, 0 LLM tokens) */
  let codeModalOpen = false;
  let codeModalState = null;
  const CODE_TOK_RE =
    /(\/\/.*$|\/\*.*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|async|await|import|export|from|default|if|else|for|while|switch|case|break|continue|try|catch|finally|throw|new|class|extends|implements|interface|type|enum|def|fn|pub|struct|impl|package|func|go|defer|select|true|false|null|undefined|None|True|False)\b|\b\d+(?:\.\d+)?\b)/g;

  function highlightCodeLine(rawLine) {
    let out = '', last = 0, m;
    CODE_TOK_RE.lastIndex = 0;
    while ((m = CODE_TOK_RE.exec(rawLine)) !== null) {
      if (m.index > last) out += esc(rawLine.slice(last, m.index));
      const tok = m[0];
      const cls = tok.startsWith('//') || tok.startsWith('/*')
        ? 'tok-c'
        : tok[0] === "'" || tok[0] === '"' || tok[0] === '`'
          ? 'tok-s'
          : /^\d/.test(tok)
            ? 'tok-n'
            : 'tok-k';
      out += `<span class="${cls}">${esc(tok)}</span>`;
      last = m.index + tok.length;
    }
    if (last < rawLine.length) out += esc(rawLine.slice(last));
    return out || ' ';
  }

  function closeCodeModal() {
    codeModalOpen = false;
    document.getElementById('codeBackdrop')?.classList.remove('open');
  }

  async function openCodeModal(file, line = '', endLine = '', full = false) {
    const bd = document.getElementById('codeBackdrop');
    const pathEl = document.getElementById('codeModalPath');
    const metaEl = document.getElementById('codeModalMeta');
    const bodyEl = document.getElementById('codeModalBody');
    const ideEl = document.getElementById('codeModalIde');
    const copyEl = document.getElementById('codeModalCopy');
    const fullEl = document.getElementById('codeModalFull');
    if (!bd || !bodyEl) return;

    codeModalOpen = true;
    codeModalState = { file, line, endLine };
    const isKo = state.lang === 'ko';
    pathEl.textContent = `${file}${line ? `:${line}${endLine && endLine !== line ? `-${endLine}` : ''}` : ''}`;
    metaEl.textContent = isKo ? '불러오는 중...' : 'Loading...';
    ideEl.textContent = isKo ? 'IDE에서 열기' : 'Open in IDE';
    ideEl.href = editorHref(file, line);
    copyEl.textContent = t('copyBtn');
    fullEl.style.display = 'none';
    bodyEl.innerHTML = `<div class="code-modal-msg">${esc(isKo ? '로컬 파일을 읽고 있습니다...' : 'Reading local source file...')}</div>`;
    bd.classList.add('open');

    const selNode = nodeById.get(state.selectedId);
    const hints = (selNode?.sourceFiles || []).join(',');
    const qs = new URLSearchParams({ path: file });
    if (line) qs.set('line', String(line));
    if (endLine) qs.set('endLine', String(endLine));
    if (hints) qs.set('hints', hints);
    if (full) qs.set('full', '1');

    try {
      const res = await fetch(`/api/file?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        metaEl.textContent = '';
        bodyEl.innerHTML = `<div class="code-modal-msg">${esc(data.error || 'Could not load file.')}</div>`;
        return;
      }
      const hiStart = data.line || 0;
      const hiEnd = data.endLine && data.endLine >= hiStart ? data.endLine : hiStart;
      pathEl.textContent = `${data.path}${hiStart ? `:${hiStart}${hiEnd > hiStart ? `-${hiEnd}` : ''}` : ''}`;
      metaEl.textContent = data.truncated
        ? `${data.startLine}–${data.sliceEnd} / ${data.totalLines} lines`
        : `${data.totalLines} lines`;
      ideEl.href = editorHref(data.path, hiStart || '');
      codeModalState = { file: data.path, line: hiStart ? String(hiStart) : '', endLine: hiEnd ? String(hiEnd) : '' };
      if (data.truncated) {
        fullEl.textContent = isKo ? '전체 파일 보기' : 'Show full file';
        fullEl.style.display = '';
      } else {
        fullEl.style.display = 'none';
      }

      const rows = String(data.content || '').split('\n').map((rawLine, idx) => {
        const ln = (data.startLine || 1) + idx;
        const isHi = hiStart > 0 && ln >= hiStart && ln <= hiEnd;
        return `<div class="code-line${isHi ? ' hi' : ''}" data-cln="${ln}"><span class="code-ln">${ln}</span><span class="code-tx">${highlightCodeLine(rawLine)}</span></div>`;
      }).join('');
      bodyEl.innerHTML = `<div class="code-lines">${rows}</div>`;
      if (hiStart > 0) {
        const targetRow = bodyEl.querySelector(`[data-cln="${hiStart}"]`);
        if (targetRow) requestAnimationFrame(() => targetRow.scrollIntoView({ block: 'center' }));
      }
    } catch (err) {
      metaEl.textContent = '';
      bodyEl.innerHTML = `<div class="code-modal-msg">${esc(err?.message || 'Failed to read file.')}</div>`;
    }
  }

  document.getElementById('codeBackdrop')?.addEventListener('click', (e) => { if (e.target.id === 'codeBackdrop') closeCodeModal(); });
  document.getElementById('codeModalClose')?.addEventListener('click', closeCodeModal);
  document.getElementById('codeModalFull')?.addEventListener('click', () => {
    if (codeModalState) openCodeModal(codeModalState.file, codeModalState.line, codeModalState.endLine, true);
  });
  document.getElementById('codeModalCopy')?.addEventListener('click', () => {
    const txt = document.getElementById('codeModalPath')?.textContent || '';
    if (!txt) return;
    navigator.clipboard?.writeText(txt).catch(() => {});
    const b = document.getElementById('codeModalCopy');
    if (b) { b.textContent = t('copiedBtn'); setTimeout(() => { b.textContent = t('copyBtn'); }, 1200); }
  });
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a.code-ref') : null;
    if (!a || !DATA.liveApi) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const file = a.getAttribute('data-file');
    if (!file) return;
    e.preventDefault();
    openCodeModal(file, a.getAttribute('data-line') || '', a.getAttribute('data-end-line') || '', false);
  });

  window.addEventListener('keydown', (e) => {
    if (codeModalOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeCodeModal(); }
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) { e.preventDefault(); state.cmdOpen ? closeCmd() : openCmd(); return; }
    if (mod && (e.key.toLowerCase() === 'b' || e.code === 'KeyB')) {
      e.preventDefault();
      state.inspCollapsed = !state.inspCollapsed;
      renderChrome();
      refocusAfterLayoutChange(true);
      return;
    }
    if (state.cmdOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeCmd(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); state.cmdIndex = (state.cmdIndex + 1) % Math.max(1, state.cmdItems.length); updateCmd(document.getElementById('cmdInput').value); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); state.cmdIndex = (state.cmdIndex - 1 + state.cmdItems.length) % Math.max(1, state.cmdItems.length); updateCmd(document.getElementById('cmdInput').value); }
      else if (e.key === 'Enter') { e.preventDefault(); const it = state.cmdItems[state.cmdIndex]; closeCmd(); if (it) it.run(); }
      return;
    }
    if (isEditableElement(document.activeElement)) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); return; }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goForward(); return; }
    if (!e.altKey && !mod && !e.shiftKey && state.view === 'flow') {
      if (e.key === 'ArrowRight') { e.preventDefault(); stepFlowBy(1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepFlowBy(-1); return; }
    }

    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); openCmd(); }
    else if (k === '1') switchView('ontology');
    else if (k === '2') switchView('flow');
    else if (k === '3') switchView('list');
    else if (k === ' ') { e.preventDefault(); state.view === 'docs' ? goBack() : openDocsView(); }
    else if (k === 'escape') {
      if (state.view === 'docs') goBack();
      else if (state.traceTimer || state.traceStepIdx >= 0) stopTrace(false);
      else { state.selectedId = null; state.selectedEdgeKey = null; updateHighlightInPlace(); renderChrome(); }
    }
    else if (k === ']') { state.inspCollapsed = !state.inspCollapsed; renderChrome(); refocusAfterLayoutChange(true); }
    else if (k === 'f') fitCanvasToWorld(Boolean(state.selectedId), true);
    else if (k === 't') toggleFlowTrace();
    else if (k === 'j' || k === 'k') {
      const pool = visibleGraphNodes(); if (!pool.length) return;
      const idx = pool.findIndex((n) => n.id === state.selectedId);
      const next = pool[(idx + (k === 'j' ? 1 : -1) + pool.length) % pool.length];
      selectNode(next.id, false);
      if (state.view === 'list') document.querySelectorAll('.list-row').forEach((r) => { const on = r.getAttribute('data-ln') === next.id; r.classList.toggle('selected', on); if (on) r.scrollIntoView({ block: 'nearest' }); });
    }
  });

  document.addEventListener('wheel', (e) => {
    if (!(e.metaKey || e.ctrlKey || (e.shiftKey && Math.abs(e.deltaX) < 1))) return;
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (!target || target.closest('#canvasWrap')) return;
    let el = target.closest('.md-table-wrap, .md-doc pre, .matrix-wrap');
    if (!el || el.scrollWidth <= el.clientWidth + 1) {
      el = null;
      for (let cur = target; cur && cur !== document.body; cur = cur.parentElement) {
        if (cur.scrollWidth > cur.clientWidth + 1) {
          const ox = getComputedStyle(cur).overflowX;
          if (ox === 'auto' || ox === 'scroll') { el = cur; break; }
        }
      }
    }
    if (!el) return;
    const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!rawDelta) return;
    const delta = e.deltaMode === 1 ? rawDelta * 32 : rawDelta;
    e.preventDefault();
    el.scrollLeft += delta;
  }, { passive: false });

  const initRaw = window.location.hash.replace(/^#/, '');
  if (initRaw) {
    const p = new URLSearchParams(initRaw);
    if (p.get('v')) state.view = p.get('v');
    if (p.get('n') && nodeById.has(p.get('n'))) state.selectedId = p.get('n');
    if (p.get('e')) state.selectedEdgeKey = p.get('e');
    if (p.get('f') && nodeById.has(p.get('f'))) state.activeFlowId = p.get('f');
  }
  syncUrlHash(false);
  connectLiveEvents();
  renderAll(true);
})();
