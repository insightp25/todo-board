# Todo Board 프로젝트 계획 (status: pending approval)

원본: docs/PRD.md · 스택: Next.js(App Router) + TypeScript + MongoDB

## 1. 요구사항 요약
- **P0 목표(범위 재정의):** 일일/주간/1년 목표를 기간별로 **독립 관리**하는 `todo`·`doing`·`done` 칸반 보드와 주간(`period=week` 단독) 진행률 자동 집계를 구현한다.
- **P1 확장:** 단기·장기 목표 간 정합성 확보를 위한 기간 계층 연결(`parentId`) 및 부가 기능(이력 조회, 칼럼 내 정렬, 삭제 Undo)을 추가한다.

## 2. 확정할 가정 (PRD에 없는 부분 — 승인 시 함께 확인)
| # | 가정 | 이유 |
| --- | --- | --- |
| A1 | **확정:** 주 기준은 ISO 8601(월요일 00:00 ~ 일요일 23:59), 날짜는 사용자 로컬(KST) 기준 | PRD "금주" 및 주차 시작 요일 정의 보완 |
| A2 | **확정:** 주간 진행률은 `period=week`이고 해당 주에 속한 항목만 집계. 일일 항목은 포함하지 않음 | 집계 대상 명확화. P1 계층 연결(`parentId`)을 추가해도 진행률 집계 대상은 바뀌지 않음 |
| A3 | **확정:** 인증(로그인) 없음, 단일 사용자 전용 DB(MongoDB)로 데이터 저장 주체 확정 | PRD "개인 사용자" 기준, P0 스펙에서 계정 관리 제외 |
| A4 | 삭제 Undo는 소프트 삭제(`deletedAt`) 후 일정 시간 뒤 영구 삭제 | PRD P0는 "영구 삭제"이므로 P0에선 hard delete, P1에서 전환 |
| A5 | 칼럼 내 정렬은 float `order` 필드 (앞뒤 항목의 중간값) | 드롭 1회에 문서 1건만 업데이트 |
| A6 | **확정:** DB는 클라우드 MongoDB(Atlas)에 연결하고, 개발 중 Next.js 서버만 로컬에서 실행. 배포는 추후 Vercel | Vercel 서버리스는 로컬 DB에 접속할 수 없으므로 처음부터 Atlas를 사용하면 배포 시 DB 전환 작업이 없음. 개발/운영 데이터는 DB 이름(`MONGODB_DB`)으로 분리 |

## 3. 데이터 모델 (MongoDB, `items` 컬렉션)
- `_id`, `title`(1~200자), `period`: `day|week|year`, `periodKey`: `2026-12-05` / `2026-W49` / `2026`
- `status`: `todo|doing|done` (기본 `todo`), `order`: number, `parentId?`(P1), `createdAt`, `updatedAt`
- 인덱스: `{ period: 1, periodKey: 1, status: 1, order: 1 }`
- 상태·기간 값은 Zod 스키마로 서버에서 강제 (PRD "3단계 상태 값 강제")

## 4. API (Route Handlers)
- `GET /api/items?period=&periodKey=` → 항목 목록 + (`period=week`일 때) `progress { done, total, percent }`
- `POST /api/items` · `PATCH /api/items/:id` (`title`, `periodKey`, `status`, `order`) · `DELETE /api/items/:id`
- **진행률 산출 기준:** `period=week` 및 해당 `weekKey`(월~일) 항목만 집계. 공식은 `total == 0 ? 0 : Math.round(done / total * 100)`
- **동기화 및 롤백 정책:** 서버 집계를 기준값으로 하며, 클라이언트는 드래그 앤 드롭 시 낙관적 업데이트 후 응답으로 보정한다. 네트워크 오류나 4xx/5xx 응답 시 카드 위치와 진행률 수치를 직전 상태로 즉시 롤백하고 실패 알림(토스트)을 노출한다.

## 5. 구현 단계

### Phase 0 — 세팅
1. `create-next-app`(TS, App Router), `mongodb` 드라이버 + `zod`, `dnd-kit`, `vitest`, `playwright` 추가
2. **사전 준비(사용자):** Atlas 클러스터 생성, DB 사용자 생성, 개발 PC IP를 Network Access에 등록
   - `.env.example`(`MONGODB_URI`, `MONGODB_DB`), 실제 값은 `.env.local`에만 두고 `.gitignore`에 포함
   - `src/lib/db.ts` 연결 싱글턴: 서버리스(Vercel)에서도 연결이 늘어나지 않도록 `globalThis`에 클라이언트를 캐시
3. `docs/CLAUDE.md`에 명령어·구조 기록

### Phase 1 — 도메인/API (P0)
4. `src/lib/period.ts`: 오늘 → `dayKey`/`weekKey`/`yearKey` 변환 (A1: ISO 8601 월~일, KST 기준)
5. `src/lib/progress.ts`: 주간(`period=week`) 진행률 순수 함수 (A2)
6. `src/lib/schema.ts`(Zod) + `src/app/api/items/**` CRUD (인증 없이 단일 사용자 DB 접근, A3)
7. 단위 테스트: `period`, `progress` / API 통합 테스트(`mongodb-memory-server`)

### Phase 2 — UI (P0)
8. 탭(일일/주간/1년) + 기본값 금일/금주/금년 (`src/app/page.tsx`)
9. 3칼럼 보드, 카드 생성/수정/삭제 폼
10. `dnd-kit` 칼럼 간 이동 → `PATCH status`, 낙관적 업데이트 적용, 실패 시 카드 위치·진행률 롤백 및 에러 토스트 노출
11. 주간 탭 상단 진행률 % + 프로그레스 바 (주간 항목 생성/삭제/`status` 변경 시 즉시 갱신)

### Phase 3 — P1
12. 이전/다음 일·주·연 이동, 지난 주 진행률 조회
13. 동일 칼럼 내 정렬 (A5)
14. 삭제 Undo 토스트 (A4: 소프트 삭제 + 복구 API)
15. 기간 계층 연결(`parentId`) + 상위 항목 선택 UI (단기·장기 목표 정합성 구현)

## 6. 인수 기준 (테스트 가능)
1. 생성 시 `status`가 항상 `todo`, 제목 빈 값/201자 이상은 `400`
2. 잘못된 `status`/`period` 값은 `400` (API 테스트)
3. 진행률: `period=week` 항목만 집계하며 일일 항목 변경은 무관. 0건→0%, 1/3→33%, 2/3→67%, 1/2→50%(반올림) (단위/API 테스트)
4. 주간 항목 생성·삭제·`done` 진입·`done` 이탈 각각 후 진행률 수치가 새로고침 없이 바뀜 (E2E)
5. `todo`→`doing`→`done`→`todo` 모든 전환 허용 (API 테스트)
6. 카드를 다른 칼럼에 드롭하면 UI 즉시 이동 + 새로고침 후에도 유지 (E2E)
7. 드롭 `PATCH` 실패 시 카드가 원래 칼럼으로 복귀하고, 낙관적 변경된 진행률도 원복되며 에러 알림이 표시됨 (E2E, 네트워크 차단)
8. 탭 전환 시 해당 `period` 항목만 표시, 첫 진입 시 금일/금주/금년 (E2E)
9. 주 경계 테스트: 일요일 23:59 → 해당 주, 월요일 00:00 → 다음 주 (단위)
10. `npm run build`, `tsc --noEmit`, lint 통과

## 7. 리스크와 대응
| 리스크 | 대응 |
| --- | --- |
| 낙관적 UI와 서버 값 불일치 | 응답으로 항상 보정, 실패 시 카드·진행률 동시 롤백 및 에러 토스트 (AC7) |
| 주/타임존 경계 오류 | `period.ts` 한 곳에서만 계산, 경계 테스트 (AC9) |
| `order` 중간값 정밀도 고갈 | 간격 임계값 이하일 때 칼럼 재정렬(renumber) |
| 테스트가 클라우드 DB 데이터를 오염시키거나 네트워크에 의존 | 자동 테스트는 `mongodb-memory-server`로만 실행. 개발 서버는 `MONGODB_DB=todo_dev` 사용 |
| DB 접속 정보(`MONGODB_URI`) 유출 | `.env.local`만 사용하고 git 제외, `.env.example`에는 자리표시자만 기재 |
| Atlas 접속 실패 (IP 미등록, 네트워크 변경) | 사전 준비 단계에서 접속 확인, 실패 시 Network Access 목록 점검 |
| Vercel 배포 시 연결 폭증 | 연결 캐시 싱글턴(Phase 0). Vercel 환경변수 설정은 배포 단계에서 처리 (이번 범위 밖) |
| `dnd-kit`과 SSR hydration 충돌 | 보드 컴포넌트를 `"use client"`로 분리 |

## 8. 검증 단계
`npm test` → `npm run build` → `npm run e2e` → 수동으로 PRD user flow 4개 시나리오 통과 확인

## 9. 열린 질문
- 없음 (A1, A2, A3, A6 및 P0 범위 재정의 확정). Vercel 배포 작업은 이번 계획 범위에서 제외. Atlas 클러스터 생성은 Phase 0 사전 준비 항목.
