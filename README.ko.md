# vibedebt

[English](./README.md) | 한국어

기술 부채는 코드베이스에 남고, 바이브 부채는 내 머릿속에 남습니다.

AI 코딩 에이전트 덕분에 낯선 코드베이스에서도 기능을 빠르게 만들 수 있게 됐지만, PR이 머지되고 나면 정작 내 머릿속에 구조가 안 남는 문제가 생깁니다. 채팅창 설명은 금방 묻히고, 팀 레포에 문서를 커밋하자니 금방 썩어 민폐가 되고, 커밋 전 퀴즈는 작업 흐름을 깨서 며칠 못 가 지우게 됩니다.

`vibedebt`는 언어에 상관없이 코드베이스를 팀 레포 바깥(`~/.vibedebt/atlas/`)의 Plain Markdown으로 정리하고, 브라우저에서 바로 볼 수 있는 단일 파일 HTML 뷰어(`atlas.html`)로 컴파일합니다. 외부 npm 패키지, 외부 CDN, 팀 레포 변경 모두 0입니다.

---

## 시작하기

Node.js 22+만 있으면 됩니다.

```bash
# 1. 한 번만 클론하고 PC에 깔린 AI 에이전트에 스킬 연결
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
npm link --prefix ~/.local ~/.vibedebt/plugin   # 선택: 전역 `vibedebt` 명령어 등록

# 2. 작업 중인 아무 git 레포에서 실행
cd /path/to/repo
vibedebt
```

`vibedebt`를 실행하면 외부 아틀라스를 자동 초기화하고, 로컬 서버(`127.0.0.1:4173`, 사용 중이면 다음 포트로 자동 전환)를 띄워 브라우저를 엽니다. 마크다운 파일이 바뀌면 SSE로 화면이 자동 갱신됩니다.

`vibedebt setup`은 `~/.gemini`(Antigravity), `~/.claude`(Claude Code), `~/.codex`(Codex), `~/.cursor`(Cursor)를 감지해 스킬을 심볼릭 링크합니다. Antigravity는 `agy plugin install https://github.com/SeungJin051/vibedebt`로 바로 설치할 수도 있습니다. 개인 Private Git 동기화나 Obsidian Vault 연동은 [INSTALL.md](./INSTALL.md)에 정리해 두었습니다.

### 설치 없이 데모부터 열어보기

```bash
npm run demo
# examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html 생성
```

생성된 HTML 파일을 아무 브라우저로 열면 오프라인에서도 그대로 동작합니다.

---

## 실제 사용 흐름

스킬 이름이나 CLI 옵션을 외울 필요는 없습니다.

쓰고 있는 AI 코딩 도구 채팅창에 평소처럼 요청하세요.
- *"이 기능 실행 흐름 vibedebt 아틀라스에 정리해줘"*
- *"Nginx, DB 테이블 관계, 서버 리전, CI/CD 파이프라인 스캔해줘"*
- *"방금 고친 코드 기준으로 vibedebt 동기화해줘"*
- *"미확인 항목 하나 꺼내서 2분만 설명해줘"*

AI가 `~/.vibedebt/atlas/`에 노트를 쓰면 열려 있는 브라우저 화면이 바로 바뀝니다.

뷰어는 딱 2개 화면(**그래프** · **문서**)으로 구성됩니다.
- **그래프**: Rhino Grasshopper 스타일의 풀스크린 노드 캔버스(카메라 연동 그리드, 좌/우 입출력 포트 소켓, 그룹 백플레이트, 드래그 시 실시간으로 따라오는 S-커브 와이어, 부드러운 휠·핀치 줌, `▶ 흐름 재생` (`T`)). 노드를 클릭하면 우측 퀵 패널이 열리고, 더블클릭하면 문서 탭으로 바로 이동합니다.
- **문서**: 카테고리별 목차 사이드바와 풀폭 마크다운 리더. DB 스키마 문서에는 인터랙티브 SVG ERD가, CI/CD 문서에는 배포 단계 트랙이 본문 안에 바로 렌더링됩니다. `그래프에서 보기 →` 버튼으로 해당 노드로 즉시 줌인할 수 있습니다.
- **설명 듣기 (`S`)**: 특정 AI에 묶이지 않습니다. `질문 복사`로 쓰고 있는 아무 AI 채팅에 붙여넣거나, 로컬에 설치된 CLI(`claude`, `codex`, `gemini` 또는 `--tutor-cmd "ollama run ..."`)로 브라우저 안에서 바로 2분 브리핑을 받을 수 있습니다. 이해한 내용을 한 줄 남겨 저장하면 `이해함`으로 전환되고, `N` 키로 다음 미확인 항목으로 넘어갑니다.
- **주의사항 (Rules for AI)**: 레거시 함정이나 건드리면 안 되는 규칙을 적어두면 마크다운에 저장되고, 다음 AI 세션 시작 시(`hooks.json` `SessionStart`) 현재 수정 중인 파일과 관련된 규칙부터 자동 주입됩니다.

---

## 프롬프트가 아니라 코드로 막아둔 것들

코드를 읽고 요약하는 건 AI가 하지만, 아래 규칙은 순수 Node.js 스크립트가 강제합니다.

- **팀 레포 보호**: 대상 git 레포 안쪽 경로에는 초기화와 쓰기를 거부합니다.
- **파일 실존 검증**: `sync-note`는 `source_files`에 적힌 경로가 실제 디스크에 있을 때만 기록합니다.
- **내 메모 보호**: 프론트매터와 `<!-- vibedebt:auto:start -->` ~ `<!-- vibedebt:auto:end -->` 사이만 갱신합니다. 마커가 망가져 있으면 덮어쓰지 않고 중단합니다.
- **변경 감지**: `git diff -w`로 공백만 바뀐 커밋은 무시하고, 실제 코드 변경과 파일 끝을 넘어가 줄 번호가 밀린 `file:line` 참조만 잡아냅니다.

```text
~/.vibedebt/atlas/
├── repos/<repo-slug>/
│   ├── 00-Architecture.md
│   ├── flows/
│   ├── modules/
│   ├── infra/
│   ├── schemas/
│   ├── pipelines/
│   └── atlas.html
└── concepts/                 # 레포를 넘어 공유되는 개념 노트
```

모든 노트는 일반 YAML 프론트매터와 `[[Wikilinks]]`를 쓰기 때문에, `~/.vibedebt/atlas/`를 개인 Private Git 레포로 관리하거나 Obsidian Vault 경로로 지정해도 그대로 호환됩니다.

---

## CLI

평소 쓰는 명령어 (`vibedebt --help`):

```bash
vibedebt                     # 자동 초기화 + 라이브 서버 + 브라우저 오픈
vibedebt setup               # 설치된 로컬 AI 에이전트에 스킬 연결
vibedebt study [<slug>]      # 2분 브리핑 프롬프트 출력 (또는 --run으로 CLI 직접 실행)
vibedebt status              # 미확인 개수 및 git 기반 변경·줄 번호 밀림 확인
vibedebt verify <slug>       # 본문 수정 없이 이해 완료 처리
```

<details>
<summary>전체 명령어 보기 (<code>vibedebt help --all</code>)</summary>

```bash
vibedebt init [--repo <dir>] [--atlas <dir>] [--lang ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
vibedebt scan [--repo <dir>]
vibedebt stale [--repo <dir>]
vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title> --source-files <a,b>
vibedebt takeaway <slug> "<1줄 요약>" --verify
vibedebt guardrail <slug> "<주의사항>"
vibedebt recall [--repo <dir>] [--query <키워드>]
vibedebt build [--repo <dir>] [--lang ko] [--editor vscode|cursor]
vibedebt serve [--repo <dir>] [--port 4173] [--tutor-cmd "<cmd>"]
```

</details>

뷰어 단축키: `/` 또는 `Cmd/Ctrl+K` (검색, `Enter`로 첫 결과 이동), `S` (설명 듣기), `N` (다음 미확인), `T` (흐름 재생), `Esc` (닫기/초기화).

---

## 개발 및 테스트

```bash
npm test      # Node 내장 테스트 러너로 23개 단위·통합 테스트 실행
npm run demo  # 내장 MCP Gateway 데모 다시 빌드
```

PR 시 외부 npm 의존성 0개, `atlas.html` 외부 CDN 0개, 대상 레포 무변경(zero-footprint), 특정 AI 벤더 비종속 원칙을 유지해 주세요.

## 라이선스

[MIT](./LICENSE)
