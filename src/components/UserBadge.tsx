"use client";

import { useState } from "react";
import type { User } from "@/lib/types";
import styles from "./todo.module.css";

/** Sidebar footer: who is logged in, and the logout button. */
export function UserBadge({ user, onLogout }: { user: User; onLogout: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const logout = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await onLogout();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className={styles.userBadge}>
      <div className={styles.userInfo}>
        {/* GitHub avatars are remote and tiny; next/image would need a remotePatterns allowlist. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.avatar} src={user.avatarUrl} alt="" width={32} height={32} />
        <span className={styles.username}>{user.username}</span>
      </div>
      <button type="button" className={styles.logoutButton} onClick={logout} disabled={busy}>
        로그아웃
      </button>
      {failed ? (
        <p className={styles.userError} role="alert">
          로그아웃하지 못했습니다. 다시 시도해 주세요.
        </p>
      ) : null}
    </div>
  );
}
