import type { ResolveHook } from "node:module";

export const resolve: ResolveHook = (specifier, context, nextResolve) => {
  if (specifier === "open") {
    return {
      url: new URL("./token-browser.ts", import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
};
