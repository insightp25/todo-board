import { useCallback, useEffect, useRef, useState } from "react";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  kind: "error" | "info";
  action?: ToastAction;
}

export interface PushOptions {
  kind?: Toast["kind"];
  action?: ToastAction;
  /** Milliseconds before the toast disappears. Default 5000. */
  duration?: number;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, options: PushOptions = {}) => {
      const id = nextId.current++;
      setToasts((current) => [
        ...current,
        { id, message, kind: options.kind ?? "info", action: options.action },
      ]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), options.duration ?? 5000),
      );
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach(clearTimeout);
      active.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}

export type Notify = ReturnType<typeof useToasts>["push"];
