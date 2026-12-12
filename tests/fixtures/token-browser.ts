import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { writeFile } from "node:fs/promises";

export default async function open(url: string) {
  if (process.env.TEST_OPEN_FAIL === "1") throw new Error("browser unavailable");
  if (process.env.TEST_OPEN_EXIT_FAIL === "1") {
    const child = Object.assign(new EventEmitter(), { exitCode: null });
    setImmediate(() => child.emit("close", 1));
    return child;
  }
  assert.ok(process.env.TEST_OPEN_FILE);
  await writeFile(process.env.TEST_OPEN_FILE, url);
  return { exitCode: 0 };
}
