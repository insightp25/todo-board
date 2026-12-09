"use client";

import { startTransition, useCallback, useEffect, useState } from "react";
import { api, ApiError, UNAUTHORIZED_EVENT } from "@/lib/api-client";
import type { User } from "@/lib/types";
import { LoginScreen } from "./LoginScreen";
import { Workspace } from "./Workspace";
import styles from "./todo.module.css";

type Auth =
  | { state: "loading" }
  | { state: "out" }
  | { state: "error" }
  | { state: "in"; user: User };

/**
 * Decides between the login screen and the board. Nothing under <Workspace> (and so no
 * /api/items request) exists until /api/me has said who is logged in.
 */
export function TodoApp() {
  const [auth, setAuth] = useState<Auth>({ state: "loading" });
  const [authError, setAuthError] = useState<string | null>(null);

  const check = useCallback(() => {
    setAuth({ state: "loading" });
    api
      .me()
      .then((user) => setAuth({ state: "in", user }))
      .catch((error) => setAuth(error instanceof ApiError && error.status === 401 ? { state: "out" } : { state: "error" }));
  }, []);

  useEffect(() => {
    // Read after mount, never while rendering: the prerendered HTML must not depend on the URL.
    const url = new URL(window.location.href);
    const code = url.searchParams.get("auth_error");
    if (code) {
      startTransition(() => setAuthError(code));
      url.searchParams.delete("auth_error");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    startTransition(check);
  }, [check]);

  // Any API call that answers 401 (the session expired or was deleted) ends up here.
  useEffect(() => {
    const onUnauthorized = () => setAuth({ state: "out" });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setAuthError(null);
    setAuth({ state: "out" });
  }, []);

  if (auth.state === "loading") {
    return (
      <p className={styles.loading} role="status">
        불러오는 중…
      </p>
    );
  }
  if (auth.state === "error") {
    return (
      <div className={styles.loginPage}>
        <div className={styles.loginCard}>
          <p className={styles.loginError} role="alert">
            서버에 연결할 수 없습니다.
          </p>
          <button type="button" className={styles.loginButton} onClick={check}>
            다시 시도
          </button>
        </div>
      </div>
    );
  }
  if (auth.state === "out") return <LoginScreen error={authError} />;
  return <Workspace user={auth.user} onLogout={logout} />;
}
