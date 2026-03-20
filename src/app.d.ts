import type { DefaultSession } from "@auth/sveltekit";

declare module "@auth/sveltekit" {
  interface Session {
    accessToken?: string;
    user: {
      id: string;
      // ... other properties
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    accessToken?: string;
  }
}
// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {};
