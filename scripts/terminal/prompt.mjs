import { createInterface } from "node:readline";
import { prompt } from "./output.mjs";

export function createPrompter() {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const lines = input[Symbol.asyncIterator]();

  return {
    async ask(question) {
      prompt(question);
      const { value, done } = await lines.next();
      return !done && /^(|y|yes)$/i.test(value.trim());
    },
    close() {
      input.close();
    },
  };
}
