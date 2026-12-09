"use client";

import { useState, type FormEvent } from "react";
import { TITLE_MAX } from "@/lib/schema";
import type { ItemDto } from "@/lib/types";
import type { Period } from "@/lib/period";
import { EMPTY_PARENT_HINT } from "./hierarchy";
import { ParentSelect } from "./ParentSelect";
import styles from "./todo.module.css";

interface Props {
  placeholder: string;
  period: Period;
  parents: ItemDto[] | null;
  onAdd: (title: string, parentId?: string) => Promise<boolean>;
}

export function AddItemForm({ placeholder, period, parents, onAdd }: Props) {
  const [title, setTitle] = useState("");
  const [chosenParent, setParentId] = useState<string | null>(null);
  // A choice made on another day/week is no longer on offer: treat it as unset.
  const parentId = parents?.some((p) => p.id === chosenParent) ? chosenParent : null;
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || pending) return;
    setPending(true);
    const added = await onAdd(trimmed, parentId ?? undefined);
    setPending(false);
    if (added) setTitle("");
  };

  return (
    <form className={styles.addForm} onSubmit={submit}>
      <input
        className={styles.addInput}
        aria-label="새 할 일 제목"
        placeholder={placeholder}
        value={title}
        maxLength={TITLE_MAX}
        onChange={(e) => setTitle(e.target.value)}
      />
      <ParentSelect
        label="새 할 일의 상위 항목"
        value={parentId}
        parents={parents}
        emptyHint={EMPTY_PARENT_HINT[period]}
        onChange={setParentId}
      />
      <button className={styles.addButton} type="submit" disabled={pending || !title.trim()}>
        추가
      </button>
    </form>
  );
}
