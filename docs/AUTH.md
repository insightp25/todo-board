# GitHub 로그인 설정

할 일은 로그인한 GitHub 사용자별로 저장된다. 로그인하지 않으면 보드도 API도 쓸 수 없다(API는 401).

## 1. GitHub OAuth App 만들기
1. GitHub → Settings → Developer settings → OAuth Apps → **New OAuth App**
2. 입력
   - Application name: 아무거나 (예: `todo-board (dev)`)
   - Homepage URL: `http://localhost:3000`
   - Authorization callback URL: `http://localhost:3000/auth/github/callback`
3. 만든 뒤 **Client ID**를 복사하고 **Generate a new client secret**으로 시크릿을 만든다.

배포(Vercel)용은 별도 OAuth App을 하나 더 만든다. callback URL을 `https://<배포 도메인>/auth/github/callback`으로 둔다.
프록시 뒤에서 도메인이 달라 보이면 `AUTH_BASE_URL=https://<배포 도메인>`을 설정한다.

## 2. 환경변수
`.env.example`을 참고해 `.env.local`(또는 `.env`)에 넣는다. 이 파일들은 git에서 제외된다.

| 변수 | 설명 |
| --- | --- |
| `GITHUB_CLIENT_ID` | OAuth App의 Client ID |
| `GITHUB_CLIENT_SECRET` | OAuth App의 Client secret. 코드에 쓰지 않고 환경변수로만 읽는다 |
| `AUTH_BASE_URL` | (선택) 앱의 공개 주소 |

둘 중 하나라도 없으면 `/auth/github`는 로그인 화면으로 돌아가며 "로그인 설정이 되어 있지 않습니다"를 보여준다.

## 3. 동작
- `GET /auth/github`: 무작위 `state`를 httpOnly 쿠키에 저장하고 GitHub로 보낸다.
- `GET /auth/github/callback`: `state`를 확인하고 code를 토큰으로 바꿔 GitHub 프로필을 읽는다.
  `username`과 `avatar_url`을 `users`에 저장(재로그인 때 갱신)하고 세션 쿠키를 발급한다. GitHub access token은 저장하지 않는다.
- `POST /auth/logout`: 서버의 세션 문서를 삭제하고 쿠키를 만료시킨다. 이전 쿠키는 즉시 쓸 수 없다.
- `GET /api/me`: 로그인한 사용자(`username`, `avatarUrl`), 아니면 401.
- 세션은 7일간 유효하다. 쿠키에는 무작위 토큰만 있고, DB에는 그 해시만 저장된다 (httpOnly, SameSite=Lax, https에서는 Secure).

## 4. 기존 데이터 마이그레이션
로그인 도입 전에 만든 할 일에는 소유자(`userId`)가 없어 누구에게도 보이지 않는다. 한 사용자에게 귀속시킨다.

1. 앱에 GitHub으로 한 번 로그인한다 (사용자 문서가 만들어진다).
2. 미리보기: `npm run migrate:owner -- <github-username> --dry-run`
3. 실행: `npm run migrate:owner -- <github-username>`

소유자가 없는 항목에만 적용되므로 다시 실행해도 안전하고, 이미 소유자가 있는 항목은 건드리지 않는다.
스크립트는 `.env.local`, `.env`의 `MONGODB_URI`/`MONGODB_DB`를 사용한다.

## 5. 테스트
단위·E2E 테스트는 실제 GitHub에 접속하지 않는다. 단위 테스트는 GitHub 응답을 모킹하고, E2E는 `e2e/fake-github.mjs`의
로컬 가짜 GitHub 서버를 사용한다. 따라서 **실제 GitHub과의 연동은 위 설정을 마친 뒤 직접 한 번 로그인해서 확인**해야 한다.

## 로그아웃 후 다시 로그인할 때
앱의 로그아웃은 이 앱의 세션만 지웁니다. github.com의 로그인은 그대로 남습니다. 그래서 로그인 요청에 `prompt=select_account`를 붙여, 다시 로그인할 때마다 GitHub가 계정 선택 화면을 보여 주게 합니다(`src/app/auth/github/route.ts`). GitHub에 로그인돼 있는 계정과 다른 계정을 고를 수 있습니다.
