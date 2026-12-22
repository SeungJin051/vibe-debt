# vibedebt

[English](./README.md) | 한국어

AI 코딩 시대의 읽기 전용 코드베이스 온톨로지 · 아키텍처 탐색기.
어떤 언어의 레포지토리든 팀 레포 바깥(`~/.vibedebt/atlas/`)의 Plain Markdown으로 정리하고,
단일 오프라인 `atlas.html`로 컴파일해 *AI가 짠 코드도 내 머릿속 지도로 남깁니다*.

외부 npm 의존성 0개. 외부 CDN 0개. 팀 레포 파일 변경 0개.

<img alt="vibedebt 온톨로지 뷰어 화면" src="docs/preview.png" width="100%" />

## 빠른 시작

Node.js 22+만 있으면 바로 실행됩니다.

```bash
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
cd /path/to/repo && node ~/.vibedebt/plugin/bin/vibedebt.mjs bootstrap && node ~/.vibedebt/plugin/bin/vibedebt.mjs
```

설치 없이 오프라인 MCP Gateway 데모부터 열어보기: `npm run demo`

## 문서

자세한 설치, 명령어, 내장 MCP 서버 설정은 아래 문서를 참고하세요:

* [설치 및 동기화 가이드](./INSTALL.md) — Antigravity, Claude Code, Codex, Cursor 연동, MCP 서버, Obsidian · Private Git 동기화
* [CLI · MCP · 단축키 레퍼런스](./docs/reference.md) — 전체 명령어, 뷰어 단축키, 아틀라스 구조, 코드 레벨 안전장치
* [오프라인 데모 아틀라스](./examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html) — 단일 파일 HTML 데모

<hr>

<img alt="vibedebt 엠블럼" src="docs/emblem.jpg" width="320" />

> 기술 부채는 코드베이스에 남고,<br>
> 바이브 부채는 내 머릿속에 남습니다.<br>
> 팀 레포 바깥의 Plain Markdown,<br>
> 한 장의 오프라인 아틀라스로 전체 구조를 한눈에.

[MIT License](./LICENSE)로 배포됩니다.
