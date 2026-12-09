"use client";

import type { ItemDto } from "@/lib/types";
import styles from "./todo.module.css";

interface Props {
  label: string;
  value: string | null;
  /** Candidates one level up; null while unknown or when this level has no parent. */
  parents: ItemDto[] | null;
  /** Shown when there is nothing to pick, e.g. "이 주에 주간 목표 없음". */
  emptyHint: string;
  disabled?: boolean;
  onChange: (parentId: string | null) => void;
}

export function ParentSelect({ label, value, parents, emptyHint, disabled, onChange }: Props) {
  if (parents === null) return null;
  const known = value === null || parents.some((p) => p.id === value);
  const nothingToPick = parents.length === 0 && value === null;
  return (
    <select
      className={styles.parentSelect}
      aria-label={label}
      value={value ?? ""}
      disabled={disabled || nothingToPick}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">{nothingToPick ? emptyHint : "상위 항목 없음"}</option>
      {!known && <option value={value as string}>다른 기간의 상위 항목</option>}
      {parents.map((parent) => (
        <option key={parent.id} value={parent.id}>
          {parent.title}
        </option>
      ))}
    </select>
  );
}
