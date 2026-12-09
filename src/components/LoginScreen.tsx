import styles from "./todo.module.css";

/** Why a GitHub login attempt failed, keyed by the `auth_error` code the callback redirects with. */
export const AUTH_ERRORS: Record<string, string> = {
  denied: "GitHub 로그인을 취소했습니다.",
  state: "로그인 요청이 만료되었거나 올바르지 않습니다. 다시 시도해 주세요.",
  code: "GitHub에서 로그인 정보를 받지 못했습니다. 다시 시도해 주세요.",
  exchange: "GitHub 인증을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  profile: "GitHub 프로필을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  config: "서버에 GitHub 로그인 설정이 없습니다. 관리자에게 문의해 주세요.",
  server: "서버 오류로 로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};

export function LoginScreen({ error }: { error?: string | null }) {
  const message = error ? (AUTH_ERRORS[error] ?? AUTH_ERRORS.server) : null;
  return (
    <main className={styles.loginPage}>
      <div className={styles.loginCard}>
        <h1 className={styles.title}>할 일 보드</h1>
        <p className={styles.loginHint}>할 일을 보려면 로그인해 주세요.</p>
        {message ? (
          <p className={styles.loginError} role="alert">
            {message}
          </p>
        ) : null}
        {/* A plain link: this is a full-page redirect to GitHub, not a client-side route. */}
        <a className={styles.loginButton} href="/auth/github">
          GitHub로 로그인
        </a>
      </div>
    </main>
  );
}
