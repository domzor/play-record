import { styleText } from "node:util";

export function info(message, stream = process.stdout) {
  stream.write(`${styleText("gray", message, { stream })}\n`);
}

export function success(message, stream = process.stdout) {
  stream.write(`${styleText("green", message, { stream })}\n`);
}

export function warning(message) {
  const stream = process.stderr;
  stream.write(`${styleText("yellow", message, { stream })}\n`);
}

export function error(message) {
  const stream = process.stderr;
  stream.write(`${styleText("red", message, { stream })}\n`);
}

export function prompt(message) {
  const stream = process.stderr;
  stream.write(styleText("cyan", message, { stream }));
}
