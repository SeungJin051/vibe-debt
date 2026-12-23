# vibe-debt

[English](./README.md) | 한국어

어떤 코드베이스든 팀 레포를 건드리지 않고 로컬 Markdown과 단일 오프라인 `atlas.html` 지도로 정리합니다 — 네이티브 `tree-sitter` AST를 품은 단일 Rust 바이너리.

![vibe-debt — 얽힌 코드 부채를 아틀라스 지도로 정리](docs/hero.jpg)

## 왜 만들었나요

AI 코딩 에이전트 덕분에 기능은 빠르게 만들 수 있게 됐지만, PR이 머지되고 일주일만 지나도 정작 내 코드가 남의 코드처럼 느껴집니다. 채팅창에서 들은 설명은 세션이 끝나면 묻히고, 팀 레포에 문서를 커밋하자니 금방 낡아서 부담이 됩니다.

`vibe-debt`는 `rayon` 병렬 스캔과 네이티브 `tree-sitter` AST(TS/TSX, JS/JSX, Python, Go, Rust, Java)로 수십 ms 만에 모듈 경계, 심볼(`file:line`), 연결 계약을 뽑아 `~/.vibedebt/atlas/`에 일반 마크다운으로 정리하고 브라우저 2-Pane 읽기 전용 뷰어로 띄워줍니다. Node나 Python 런타임도 필요 없고, 팀 레포에는 파일 하나 추가되지 않습니다.

## 빠른 시작

### 1줄 설치 (런타임 불필요)

```bash
curl -fsSL https://raw.githubusercontent.com/SeungJin051/vibe-debt/main/install.sh | sh
```

또는 `npx`로 설치 없이 바로 실행:

```bash
npx vibe-debt setup
```

또는 Cargo로 소스 빌드:

```bash
cargo install --git https://github.com/SeungJin051/vibe-debt.git
vibe-debt setup
```

### 아무 레포나 지도 만들기

```bash
cd /path/to/your-repo
vibe-debt bootstrap   # tree-sitter AST 기반 스켈레톤을 수십 ms 만에 생성
vibe-debt             # 브라우저에서 라이브 2-Pane 뷰어 열기 (SSE 자동 새로고침)
```

내장 오프라인 데모 다시 빌드하기:

```bash
cargo run --release -- build --atlas ./examples/mcp-gateway-demo --repo-slug demo-mcp-gateway --skip-stale
```

## 문서

- [빠른 시작 플레이북 (복붙용 프롬프트)](./docs/quickstart.ko.md) — 2-Pass 워크플로우, 복붙 프롬프트 3종, 멈추는 기준
- [설치 및 동기화](./INSTALL.md) — Claude Code, Cursor, Codex, Antigravity 연결, Obsidian · Git 동기화
- [CLI · MCP · 단축키](./docs/reference.md) — 명령어, 내장 MCP 서버, 뷰어 단축키, 안전장치

## 라이선스

[MIT](./LICENSE)
