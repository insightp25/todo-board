"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Status } from "@/lib/schema";
import type { ItemDto } from "@/lib/types";
import { Card } from "./Card";
import styles from "./todo.module.css";

interface Props {
  status: Status;
  items: ItemDto[];
  onRename: (id: string, title: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  parents: ItemDto[] | null;
  onSetParent: (id: string, parentId: string | null) => Promise<boolean>;
}

export function Column({ status, items, onRename, onDelete, parents, onSetParent }: Props) {
  const headingId = `column-${status}`;
  // The droppable id is the status name; resolveDrop() relies on that.
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      className={`${styles.column} ${isOver ? styles.columnOver : ""}`}
      aria-labelledby={headingId}
      data-status={status}
    >
      <header className={styles.columnHeader}>
        <span className={`${styles.dot} ${styles[`dot_${status}`]}`} aria-hidden />
        <h2 id={headingId} className={styles.columnTitle}>
          {status}
        </h2>
        <span className={styles.count} aria-label={`${items.length}건`}>
          {items.length}
        </span>
      </header>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ul className={styles.cardList}>
          {items.map((item) => (
            <Card
              key={item.id}
              item={item}
              onRename={onRename}
              onDelete={onDelete}
              parents={parents}
              onSetParent={onSetParent}
            />
          ))}
        </ul>
      </SortableContext>
      {items.length === 0 && <p className={styles.empty}>비어 있음</p>}
    </section>
  );
}
