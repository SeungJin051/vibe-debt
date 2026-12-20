# vibedebt

[English](./README.md) | **한국어**

> **기술 부채는 코드베이스에 남고, 바이브 부채는 내 머릿속에 남습니다.**

`vibedebt`는 팀 레포지토리에 파일 하나도 추가하지 않고(Zero-footprint), 어떤 언어의 코드베이스든 **외부 Plain Markdown 아키텍처 아틀라스**와 **단일 파일 인터랙티브 온톨로지 HTML 뷰어(`atlas.html`)**로 정리해 주는 무의존성 에이전트 플러그인·스크립트 도구입니다.

---

## 왜 `vibedebt`가 필요한가요?

AI 코딩 에이전트 덕분에 기능 구현 속도는 빨라졌지만, 네 가지 부채가 동시에 쌓입니다.

1. **이해 부채 (Comprehension debt)**: 코드는 돌아가고 PR도 머지되지만, 이 기능이 *언제 호출되고*, *FE/BE 경계를 어떻게 넘으며*, *프로토콜 용어가 코드 몇 번째 줄에 매핑되는지* 머릿속 지도가 비어 있습니다.
2. **레거시 환경에서의 개인 방어**: 팀 문화나 레포 룰을 한 번에 바꿀 수 없는 레거시 코드베이스에서는 AI 에이전트가 주변 안티패턴을 빠르게 복제합니다.
3. **휘발되는 기술 자산**: 채팅창 설명은 사라지고, 팀 레포 안에 `.md`를 두면 금방 썩어 민폐가 됩니다.
4. **흐름을 끊지 않는 검증**: 커밋 전 팝업 퀴즈는 작업 몰입을 깨서 3일 안에 삭제하게 됩니다.

### `gstack` / `pstack` / `ponytail`과의 역할 분담

| 도구 | 핵심 초점 |
|---|---|
| `gstack` / `pstack` / `ponytail` | **AI 에이전트**가 덜 망가진 코드를 빠르게 PR로 내도록 보조 *(에이전트 중심)* |
| **`vibedebt`** | **개발자 본인의 멘탈 모델, 레거시 가드레일, 에버그린 개념**을 외부 아틀라스로 축적 *(사람의 이해 중심 · Zero-footprint)* |

서로 경쟁하는 도구가 아니라 보완 관계입니다. 에이전트가 코드를 빨리 찍어낼수록 외부에 살아있는 아키텍처 지도의 가치가 커집니다.

---

## 생성되는 구조 (팀 레포지토리 변경 0바이트)

```text
~/.vibedebt/atlas/                       # 외부 경로 (개인 Private Git 레포 또는 Obsidian Vault 연동 가능)
├── repos/
│   └── <repo-slug>/
│       ├── 00-Architecture.md           # 시스템 경계 & 진입점
│       ├── flows/                       # 엔드투엔드 실행 흐름 (레포당 5~15개)
│       ├── modules/                     # 논리 모듈 & 경계 (레포당 10~20개)
│       ├── infra/                       # Nginx/엣지, Docker/K8s, Terraform, 서버 리전
│       ├── schemas/                     # DB 테이블 수·PK/FK 관계도 (인터랙티브 SVG ERD)
│       ├── pipelines/                   # CI/CD 워크플로우 및 단계별 배포 트랙
│       └── atlas.html                   # 단일 파일 인터랙티브 뷰어 (무CDN · 오프라인 · EN/KO 전환)
└── concepts/                            # 이직·프로젝트를 넘어 쌓이는 에버그린 기술 개념
    ├── MCP Protocol.md
    └── FE-BE Error Contract.md
```

### 프롬프트가 아니라 코드로 강제하는 핵심 보장

* **Zero-footprint 가드**: 대상 Git 레포 내부에는 아틀라스 초기화 및 쓰기를 거부합니다.
* **실존 파일 앵커 검증**: `sync-note`는 `--source-files`의 모든 파일이 실제 디스크에 존재하는지 검증한 뒤에만 기록합니다.
* **사람이 쓴 메모 보호**: `<!-- vibedebt:auto:start -->` ~ `<!-- vibedebt:auto:end -->` 사이와 프론트매터만 갱신합니다. 마커가 손상되면 덮어쓰지 않고 중단합니다.
* **Git 기반 Staleness 감지**: `check_stale.mjs`가 `source_files` + `source_commit`을 `git diff` 및 워킹트리와 대조해 변경된 노트만 추려냅니다.
* **Draft → Verified 이해 부채 추적**: 새로 매핑되거나 변경된 노트는 `status: draft`(점선 테두리 + 부채 카운터)로 시작합니다. 내용을 확인한 뒤 `vibedebt verify <slug>`를 실행하면 퀴즈 없이 소유 완료(`verified`)로 전환됩니다.
* **선언형 인프라 · DB ERD · CI/CD 뷰**: `vibedebt-infra` 스킬로 레포 내 Nginx/Docker/K8s/Terraform 리전(`infra`), DB 테이블 수와 FK 관계도 SVG ERD(`schema`), CI/CD 파이프라인 단계(`pipeline`)를 시크릿 값 마스킹 원칙하에 매핑합니다.
* **세션 시작 시 레거시 가드레일 자동 주입**: 노트의 `## Guardrails` 아래에 적어둔 주의사항이 `SessionStart` 훅(`hooks.json`)으로 자동 주입되어 다음 세션의 AI가 레거시 함정을 반복하지 않게 막습니다.
* **EN / KO 다국어 지원**: `--lang ko`로 한국어 기본 노트 템플릿 및 UI를 지정할 수 있으며, `atlas.html` 상단 버튼으로 즉시 `EN / KO` 전환이 가능합니다.

---

## 빠른 시작 (딱 3줄)

**Node.js 22+**만 있으면 됩니다 (`npm install` 불필요, 외부 패키지 의존성 0개).

```bash
# 1. 한 번만 설치 & 내 PC의 AI 에이전트(Antigravity / Claude / Codex / Cursor) 자동 연결
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
npm link --prefix ~/.local ~/.vibedebt/plugin   # `vibedebt` 전역 명령어 등록 (선택)

# 2. 아무 팀 레포 안에서 `vibedebt` 한 줄 (자동 외부 초기화 + 브라우저 오픈 + 실시간 자동 동기화)
cd /path/to/your-repo
vibedebt

# 3. 쓰는 AI 코딩 에이전트에게 평소처럼 말하기
#    "이 기능 실행 흐름 vibedebt 아틀라스에 정리해줘"
#    "미확인 초안 하나 꺼내서 2분만 설명해줘"
```

*(Antigravity 사용자는 `agy plugin install https://github.com/SeungJin051/vibedebt` 한 줄로 바로 설치됩니다. Private Git 동기화 및 선택적 Obsidian Vault 연동은 [INSTALL.md](./INSTALL.md)를 참고하세요.)*

### 내장 MCP Gateway 데모 2초 만에 보기

```bash
npm run demo
# examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html 생성
```

생성된 `atlas.html`을 열면 5레인 무채색 온톨로지 그래프(팬/줌/드래그/`▶ 추적`), 드래그로 너비 조절 가능한 Inspector, 키보드 단축키(`/` 검색 · `S` 학습 · `N` 다음 초안 · `T` 추적), **인프라 · DB** 탭(Nginx/EKS `ap-northeast-2`, PostgreSQL 4테이블 SVG ERD, GitHub Actions CI/CD 트랙), 레거시 가드레일을 바로 탐색할 수 있습니다.

### 일상 사용법 (퀴즈 없음 · 특정 AI 종속 없음)

스킬 이름 5개나 CLI 명령어 12개를 외울 필요가 없습니다.

- **AI 채팅창에서** (Antigravity, Claude Code, Cursor, Codex, Gemini): 자연어로 *"이 흐름 아틀라스에 매핑해줘"*, *"인프라랑 DB 테이블 구조 스캔해줘"*, *"아틀라스 동기화해줘"*, *"미확인 초안 설명해줘"*라고 말하면 됩니다.
- **브라우저에서** (`vibedebt`): **실시간 SSE 자동 동기화(`● 라이브`)**로 켜두면 AI가 노트를 쓸 때마다 지도가 자동 갱신됩니다. **`S`** 키로 학습 패널을 열고(프롬프트 1클릭 복사 또는 로컬 `claude`/`codex`/`gemini`/커스텀 CLI 호출), 1줄 메모 저장 & **`✓ 확인 완료`** 후 **`N`** 키로 다음 초안으로 넘어가세요.

---

## CLI 레퍼런스

일상에서 쓰는 명령어 (`vibedebt --help`):

```bash
vibedebt                     # 자동 외부 초기화 + 라이브 서버 + 브라우저 오픈 + 실시간 SSE 동기화
vibedebt setup               # 설치된 Antigravity / Claude / Codex / Cursor에 스킬 자동 연결
vibedebt study [<slug>]      # 2분 학습 브리핑 프롬프트 생성 (또는 --run으로 로컬 AI CLI 직접 실행)
vibedebt status              # 미확인 초안 개수 + git 기반 변경/라인 밀림 검사
vibedebt verify <slug>       # 본문을 건드리지 않고 확인 완료(verified)로 전환
```

<details>
<summary>에이전트 · 내부 배관 명령어 전체 보기 (<code>vibedebt help --all</code>)</summary>

```bash
vibedebt init [--repo <dir>] [--atlas ~/my-atlas] [--lang ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
vibedebt scan [--repo <dir>]                                          # 스택·인프라·핫스팟 초고속 사전 스캔 (<200ms)
vibedebt stale [--repo <dir>]                                         # 공백 무시 diff(-w) + file:line 드리프트 검사
vibedebt sync-note --type <...> --title <...> --source-files <...>    # 결정적 노트 쓰기 (에이전트 스킬이 호출)
vibedebt takeaway <slug> "<내 1줄 요약>" --verify                     # 내 메모 저장 + verified 원자적 전환
vibedebt guardrail <slug> "legacyFetch 사용 금지"                     # 자동 블록 손상 없이 가드레일 1줄 추가
vibedebt recall --repo <dir> --query "mcp"
vibedebt build [--repo <dir>] [--lang ko] [--editor vscode]           # 오프라인 단일 atlas.html 컴파일
vibedebt serve [--repo <dir>] [--port 4173] [--tutor-cmd "<cmd>"]     # 브라우저 오픈 없이 라이브 서버만 실행
```

</details>

## 테스트 실행

```bash
npm test
```

프론트매터 왕복 파싱, 동적 헤더 ERD/파이프라인 파싱, Zero-footprint 가드, 실존 파일 앵커 검증, 사람 메모 보존, Draft/Verified 상태 전이, 공백 무시 Git staleness 및 라인 앵커 검사, 작업 파일 기반 가드레일 우선순위 주입, 초고속 레포 스캔, 에이전트 중립 학습 프롬프트·커스텀 CLI 러너, 라이브 `vibedebt serve` API, EN/KO 다국어 지원, 단일 파일 HTML 컴파일(내장 JS 구문 검증 포함), `SessionStart` protojson 훅 계약을 검증합니다.

## 라이선스

MIT
