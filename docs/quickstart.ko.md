# 빠른 시작 플레이북

[English](./quickstart.md) | 한국어

처음 쓰는 사람도 노트 무한 증식, 줄 번호 어긋남, 기존 설명 덮어쓰기 없이 가장 적은 토큰으로 아틀라스를 채우는 3단계 복붙 가이드입니다.

---

## 0. 최초 1회 설치 (내 PC 전체에 한 번만, 런타임 불필요)

팀 레포 안쪽이 아니라 글로벌 경로에 단일 Rust 바이너리로 한 번만 설치합니다:

```bash
curl -fsSL https://raw.githubusercontent.com/SeungJin051/vibe-debt/main/install.sh | sh
```
*(설치 시 `vibe-debt` + `vibedebt` 명령어 등록과 Claude Code · Cursor · Codex · Antigravity 내장 스킬 4종 설치까지 자동 완료됩니다.)*

---

## 1. 터미널에서 수십 ms AST 뼈대 + 라이브 뷰어 먼저 띄우기

분석할 대상 git 레포에서 실행합니다:

```bash
cd /path/to/your-repo
vibe-debt bootstrap   # tree-sitter AST 정적 뼈대 생성 (토큰 0)
vibe-debt             # 127.0.0.1:4173 라이브 뷰어 오픈 (노트 갱신 시 SSE 자동 반영)
```

이 터미널을 켜둔 상태에서 아래 프롬프트를 AI 에이전트(Claude Code, Cursor, Codex, Antigravity)에 붙여넣습니다.

---

## 2. 복붙용 프롬프트 (2-Pass 워크플로우)

### 프롬프트 1 — 초기 전체 지도 (Pass 1, 레포당 1회)

```text
vibedebt-map 스킬 기준으로 이 레포의 핵심 구조를 내 vibedebt 아틀라스에 정리해줘.
- 먼저 `vibedebt scan --deep`로 `repoProfile`을 확인하고 레포 성격에 맞게 레이어를 맞춰줘 (프론트 레포에 억지 BE/DB 넣지 말 것).
- 전체 노트 수는 20개 이내로 유지해줘: 아키텍처 1개 + 핵심 실행 흐름 3~5개 + 주요 논리 모듈 중심.
- 각 노트에는 생략 없이 `## How It Works`(동작 원리), `## 핵심 개념 & CS 지식`, `## Connection Contracts`, `## Hidden Assumptions & Failure Modes`를 충실히 적어줘.
- 줄 번호는 절대 눈대중으로 세지 말고 `rg -n` 또는 `vibedebt scan --deep` 결과에서 확인된 정확한 `file:line`만 인용해줘.
- `vibedebt sync-batch`로 일괄 기록한 뒤 `vibedebt check` 에러 0이 나올 때까지 검증하고 끝내줘.
```

### 프롬프트 2 — 지금 만질 피처 1개만 깊게 보강 (Pass 2, 필요할 때만)

무한으로 새 피처를 파지 말고, 실제로 이해가 필요한 모듈/흐름 하나만 지정해 기존 노트에 병합합니다:

```text
vibedebt 아틀라스에서 `[피처 또는 모듈명]` 영역만 깊게 보강해줘.
- 독립된 핵심 실행 흐름이 아닌 이상 새 노트를 남발하지 말고(전체 24개 이하 유지), 기존에 있는 AI 노트를 먼저 읽은 뒤 기존 계약·실패모드·CS 지식을 유지하면서 병합(merge)해줘.
- 모든 `file:line` 앵커는 `rg -n`으로 직접 확인한 줄 번호만 써줘.
- 마지막에 `vibedebt check`를 실행해서 통과 여부와 AI 보강 진행률을 알려줘.
```

### 프롬프트 3 — 코드 수정 후 동기화 (평소 유지보수)

PR 머지나 리팩터 이후(또는 뷰어 상단에 `코드 변경됨` 배너가 떴을 때):

```text
이 레포에서 `vibedebt stale`를 실행하고, 실제 코드가 바뀐 노트만 부분 갱신해줘.
- 기존 노트를 먼저 읽고 바뀐 부분만 병합해 기존 검증된 계약과 CS 설명이 날아가지 않게 유지해줘.
- 변경된 `file:line`은 `rg -n`으로 다시 확인하고 `vibedebt check` 통과까지 마무리해줘.
```

---

## 3. 언제 멈추면 되나요?

레포의 모든 파일을 100% 다 채울 필요가 없습니다. 아래 3가지만 충족하면 **거기서 멈추고 개발하시면 됩니다**:

1. `00-Architecture`와 **핵심 실행 흐름 3~5개**가 연결되어 있다.
2. `vibedebt check`가 **PASS (에러 0)** 이고 전체 노트 수가 **24개 이하**다.
3. **지금 내가 작업할 모듈 1~2개**의 연결 계약과 CS 원리가 채워져 있다. (당장 안 건드리는 레거시 영역은 스켈레톤 상태로 두는 게 정상입니다.)
