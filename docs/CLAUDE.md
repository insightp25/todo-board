# todo-board

일일/주간/1년 칸반 보드(todo·doing·done) 할 일 앱. 스펙은 `docs/PRD.md`, 구현 계획은 `docs/PLAN.md`.

## 스택
Next.js 16 (App Router) · TypeScript · MongoDB(Atlas 클라우드) · GitHub OAuth · dnd-kit · Zod · Vitest · Playwright

Next.js 16은 기존 버전과 다른 점이 있다(예: route handler의 `params`는 Promise). 코드를 쓰기 전에
`node_modules/next/dist/docs/`의 해당 문서를 읽는다 (`AGENTS.md` 참고).

## 명령어
| 명령 | 용도 |
| --- | --- |
| `npm run dev` | 로컬 개발 서버 (DB는 Atlas에 연결) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest 단위/통합 테스트 (`mongodb-memory-server`, 클라우드 DB 미사용) |
| `npm run e2e` | Playwright E2E (메모리 DB로 서버를 띄워 실행) |
| `npm run build` | 프로덕션 빌드 |
| `npm run migrate:owner -- <github-username> [--dry-run]` | 로그인 도입 전에 만든 항목(주인 없음)을 한 사용자에게 귀속 |

## 환경변수
`.env.example`을 `.env.local`로 복사해 채운다. `.env.local`은 git에서 제외된다.
- `MONGODB_URI`: Atlas 연결 문자열
- `MONGODB_DB`: DB 이름 (개발 `todo_dev`, 운영은 별도 이름)
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`: GitHub OAuth App 값. 환경변수로만 읽고 소스에 쓰지 않는다.
- 선택: `AUTH_BASE_URL`(콜백 origin), `GITHUB_AUTHORIZE_URL`·`GITHUB_TOKEN_URL`·`GITHUB_API_URL`(e2e의 가짜 GitHub용)

OAuth App 만들기와 마이그레이션 순서는 `docs/AUTH.md`.

Atlas 사전 준비: 클러스터 생성 → DB 사용자 생성 → Network Access에 개발 PC IP 등록.

## 구조
```
src/
  app/            # 페이지와 route handler (app/api/items/**, [id]/restore, api/me, auth/github, auth/github/callback, auth/logout)
  components/     # TodoApp(로그인 여부 판단), LoginScreen, Workspace(왼쪽 메뉴), UserBadge, Dashboard, PeriodNav, Board, Column, Card, AddItemForm, ParentSelect, ProgressBar, Toaster
  hooks/          # useBoard (낙관적 갱신·롤백·삭제 취소), useToasts
  lib/
    db.ts         # MongoDB 연결 싱글턴 (globalThis 캐시, URI별)
    items.ts      # 컬렉션 접근: CRUD, 소프트 삭제/복구, 상위 항목 검증, 인덱스(TTL 포함)
    period.ts     # 날짜 → dayKey / ISO weekKey / yearKey (KST, 월요일 시작), 기간 이동, parentKeyOf
    progress.ts   # 주간 진행률 계산
    ordering.ts   # 카드 순서(float 중간값, 간격이 좁아지면 재번호)
    dnd.ts        # 드래그 종료 이벤트 → 이동 계획
    undo.ts       # 삭제 취소 시간(10초)·유예·TTL 상수
    schema.ts     # Zod 스키마
    auth/         # config(env), store(users·sessions 컬렉션), session(쿠키·requireUser), github(OAuth 호출)
e2e/              # Playwright (메모리 DB + 가짜 GitHub로 서버 기동: e2e/server.mjs, fake-github.mjs)
scripts/          # migrate-owner.mjs
```

## 규칙
- 주간 진행률은 `period=week` 항목만 집계한다. 일일 항목은 포함하지 않는다.
- 자동 테스트는 클라우드 DB에 접속하지 않는다 (`mongodb-memory-server`만 사용).
- 기간 키 계산은 `src/lib/period.ts` 한 곳에서만 한다.
- 삭제는 소프트 삭제(`deletedAt`)다. 10초 안에 `POST /api/items/:id/restore`로 복구하고, 이후 TTL 인덱스가 정리한다.
- 상위 항목은 일일→주간, 주간→1년만 허용한다. 상위 항목을 지우면 하위 항목은 남고 연결만 해제된다.
- 카드에는 상위 목표 뱃지(`parentTitle`)와 하위 항목 요약·목록(`children`)을 표시한다. 서버가 목록·수정·복구 응답마다 채워 준다.

## 인증 규칙
- 모든 `/api/items/**`는 `requireUser(request)`를 먼저 호출한다. 로그인이 없으면 401이고, 입력 검증보다 앞선다.
- 항목은 `userId`(ObjectId)를 가진다. 모든 쿼리는 `mine(owner)` 조건을 쓰고, 남의 항목은 404로 응답한다(존재 여부를 알리지 않는다). DTO에는 `userId`를 싣지 않는다.
- `userId`가 없는 기존 항목은 `npm run migrate:owner`로 귀속하기 전까지 아무에게도 보이지 않는다.
- 세션은 DB에 둔다. 쿠키 `todo_session`에는 무작위 토큰만, DB(`sessions`)에는 sha256 해시만 저장한다. 로그아웃은 DB 세션을 지운다.
- OAuth `state`는 쿠키 `todo_oauth_state`와 비교하고, 콜백마다 지운다. GitHub 액세스 토큰은 저장하지 않는다.
- 로그인 실패는 `/?auth_error=<코드>`로 돌려보낸다. 코드는 고정 목록이며 임의 문자열을 화면에 싣지 않는다.
- 화면은 `/api/me`가 401이면 로그인 화면만 보여 주고 `/api/items`를 요청하지 않는다. 어느 API든 401이면 로그인 화면으로 돌아간다.
