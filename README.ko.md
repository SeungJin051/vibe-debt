# vibe-debt

[English](./README.md) | 한국어

어떤 코드베이스든 팀 레포를 건드리지 않고 로컬 Markdown과 단일 오프라인 `atlas.html` 지도로 정리합니다.

## 왜 만들었나요

AI 코딩 에이전트 덕분에 기능은 빠르게 만들 수 있게 됐지만, PR이 머지되고 일주일만 지나도 정작 내 코드가 남의 코드처럼 느껴집니다. 채팅창에서 들은 설명은 세션이 끝나면 묻히고, 팀 레포에 문서를 커밋하자니 금방 낡아서 부담이 됩니다.

`vibe-debt`는 코드의 실행 흐름, 모듈 경계, 연결 관계를 `~/.vibedebt/atlas/`에 일반 마크다운으로 모아두고 브라우저에서 바로 볼 수 있는 읽기 전용 지도로 띄워줍니다. 외부 npm 패키지도 없고, 팀 레포에는 파일 하나 추가되지 않습니다.

![vibe-debt 뷰어 화면](docs/preview.png)

## 빠른 시작

Node.js 22+만 있으면 됩니다 (`npm install` 불필요).

```bash
git clone https://github.com/SeungJin051/vibe-debt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup

cd /path/to/your-repo
node ~/.vibedebt/plugin/bin/vibedebt.mjs bootstrap   # 1~2초 만에 정적 스켈레톤 생성
node ~/.vibedebt/plugin/bin/vibedebt.mjs             # 브라우저에서 라이브 뷰어 열기
```

설치 없이 오프라인 데모부터 열어보려면:

```bash
npm run demo
```

## 문서

- [빠른 시작 플레이북 (복붙용 프롬프트)](./docs/quickstart.ko.md) — 2-Pass 워크플로우, 복붙 프롬프트 3종, 멈추는 기준
- [설치 및 동기화](./INSTALL.md) — Claude Code, Cursor, Codex, Antigravity 연결, Obsidian · Git 동기화
- [CLI · MCP · 단축키](./docs/reference.md) — 명령어, 내장 MCP 서버, 뷰어 단축키, 안전장치

## 라이선스

[MIT](./LICENSE)
