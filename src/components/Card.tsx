"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { TITLE_MAX } from "@/lib/schema";
import type { ItemDto } from "@/lib/types";
import { CHILD_KIND, EMPTY_PARENT_HINT, PARENT_KIND, STATUS_LABEL } from "./hierarchy";
import { ParentSelect } from "./ParentSelect";
import styles from "./todo.module.css";

interface Props {
  item: ItemDto;
  onRename: (id: string, title: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  parents: ItemDto[] | null;
  onSetParent: (id: string, parentId: string | null) => Promise<boolean>;
}

export function Card({ item, onRename, onDelete, parents, onSetParent }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const [busy, setBusy] = useState(false);
  const [showChildren, setShowChildren] = useState(false);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging, transform, transition } =
    useSortable({ id: item.id });

  const doneCount = item.children.filter((c) => c.status === "done").length;

  const startEdit = () => {
    setDraft(item.title);
    setEditing(true);
  };

  const commit = async () => {
    const title = draft.trim();
    setEditing(false);
    if (!title || title === item.title) return;
    setBusy(true);
    await onRename(item.id, title);
    setBusy(false);
  };

  const remove = async () => {
    setBusy(true);
    const removed = await onDelete(item.id);
    // When removed the card unmounts; only reset on failure.
    if (!removed) setBusy(false);
  };

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${styles.card} ${isDragging ? styles.cardDragging : ""}`}
      data-testid="card"
      data-item-id={item.id}
      aria-busy={busy}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className={styles.handle}
        aria-label={`"${item.title}" 이동`}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      {editing ? (
        <input
          className={styles.cardInput}
          aria-label={`"${item.title}" 제목 수정`}
          value={draft}
          maxLength={TITLE_MAX}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className={styles.cardTitle}
          title="제목 수정"
          onClick={startEdit}
          disabled={busy}
        >
          {item.title}
        </button>
      )}
      <button
        type="button"
        className={styles.cardDelete}
        aria-label={`"${item.title}" 삭제`}
        onClick={remove}
        disabled={busy}
      >
        삭제
      </button>
      <div className={styles.cardMeta}>
        {item.parentTitle && (
          <span className={styles.parentBadge} data-testid="parent-badge" title={`상위 ${PARENT_KIND[item.period]} 목표`}>
            ↑ {PARENT_KIND[item.period]}: {item.parentTitle}
          </span>
        )}
        <ParentSelect
          label={`"${item.title}" 상위 항목`}
          value={item.parentId}
          parents={parents}
          emptyHint={EMPTY_PARENT_HINT[item.period]}
          disabled={busy}
          onChange={(parentId) => void onSetParent(item.id, parentId)}
        />
        {item.children.length > 0 && (
          <button
            type="button"
            className={styles.childToggle}
            data-testid="children-toggle"
            aria-expanded={showChildren}
            onClick={() => setShowChildren((open) => !open)}
          >
            하위 {CHILD_KIND[item.period]} {item.children.length}개 · {doneCount}개 완료 {showChildren ? "▴" : "▾"}
          </button>
        )}
      </div>
      {showChildren && (
        <ul className={styles.childList} aria-label={`"${item.title}" 하위 항목`}>
          {item.children.map((child) => (
            <li key={child.id} className={styles.childItem} data-status={child.status}>
              <span>{item.period === "week" ? `${child.periodKey.slice(5).replace("-", "/")} ` : ""}{child.title}</span>
              <span className={styles.childStatus}>{STATUS_LABEL[child.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
