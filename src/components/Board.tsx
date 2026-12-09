"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useState } from "react";
import { useBoard } from "@/hooks/useBoard";
import type { Notify } from "@/hooks/useToasts";
import { resolveDrop } from "@/lib/dnd";
import type { Period } from "@/lib/period";
import { progressOf } from "@/lib/progress";
import { STATUSES } from "@/lib/schema";
import { AddItemForm } from "./AddItemForm";
import { Column } from "./Column";
import { ProgressBar } from "./ProgressBar";
import styles from "./todo.module.css";

interface Props {
  period: Period;
  periodKey: string;
  notify: Notify;
}

const PLACEHOLDER: Record<Period, string> = {
  day: "오늘 할 일을 입력하세요",
  week: "이번 주 목표를 입력하세요",
  year: "올해 목표를 입력하세요",
};

// Mouse/touch: the card under the pointer wins (that decides the position),
// otherwise the column under the pointer. Keyboard drags have no pointer, so
// they use the overlap between the dragged card and each droppable.
const collisionDetection: CollisionDetection = (args) => {
  const byPointer = pointerWithin(args);
  if (byPointer.length === 0) return rectIntersection(args);
  const card = byPointer.find((hit) => !STATUSES.some((status) => status === hit.id));
  return card ? [card] : byPointer;
};

export function Board({ period, periodKey, notify }: Props) {
  const board = useBoard(period, periodKey, notify);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    // A small distance keeps plain clicks (edit / delete) from starting a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const drop = resolveDrop(event, board.items);
    if (drop) void board.move(drop);
  };

  const activeItem = board.items.find((i) => i.id === activeId);

  return (
    <div>
      {period === "week" && board.status === "ready" && (
        <ProgressBar progress={progressOf(board.items)} />
      )}

      <AddItemForm
        placeholder={PLACEHOLDER[period]}
        period={period}
        parents={board.parents}
        onAdd={board.create}
      />

      {board.status === "error" && (
        <div className={styles.loadError} role="alert">
          <span>{board.errorMessage}</span>
          <button type="button" className={styles.retry} onClick={board.retry}>
            다시 시도
          </button>
        </div>
      )}

      {board.status === "loading" && (
        <p className={styles.loading} role="status">
          불러오는 중…
        </p>
      )}

      {board.status === "ready" && (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={(event) => setActiveId(String(event.active.id))}
          onDragEnd={onDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <div className={styles.columns}>
            {STATUSES.map((status) => (
              <Column
                key={status}
                status={status}
                items={board.items
                  .filter((item) => item.status === status)
                  .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))}
                onRename={board.rename}
                onDelete={board.remove}
                parents={board.parents}
                onSetParent={board.setParent}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeItem ? (
              <div className={`${styles.card} ${styles.overlay}`}>
                <span className={styles.cardTitle}>{activeItem.title}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
