import { afterEach } from "vitest";

// DOM helpers are only needed (and only importable) in jsdom test files.
if (typeof document !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
  const { cleanup } = await import("@testing-library/react");
  afterEach(cleanup);
}
