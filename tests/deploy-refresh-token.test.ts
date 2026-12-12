import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test, type TestContext } from "vitest";

const execFileAsync = promisify(execFile);
const script = fileURLToPath(new URL("../scripts/deploy-refresh-token.mjs", import.meta.url));

interface SetupOptions {
  metadata?: "repo" | "project" | "missing";
  failVercelUpdate?: boolean;
  failDeployment?: boolean;
  failGitHub?: boolean;
  forceColor?: boolean;
}

async function run(command: string, args: string[], cwd: string) {
  return execFileAsync(command, args, { cwd, encoding: "utf8" });
}

async function setupDeployment(t: TestContext, options: SetupOptions = {}) {
  const {
    metadata = "repo",
    failVercelUpdate = false,
    failDeployment = false,
    failGitHub = false,
    forceColor = false,
  } = options;
  const temp = await mkdtemp(join(tmpdir(), "spotify-deploy-test-"));
  t.onTestFinished(() => rm(temp, { recursive: true, force: true }));

  const root = join(temp, "repo");
  const remote = join(temp, "origin.git");
  const bin = join(temp, "bin");
  await Promise.all([mkdir(root), mkdir(bin)]);
  await writeFile(join(root, ".env"), "SPOTIFY_REFRESH_TOKEN=refresh-token-value\n");
  await writeFile(join(root, ".gitignore"), "/.env\n/.vercel/\n");

  await run("git", ["init", "--bare", "--initial-branch=main", remote], root);
  await run("git", ["init", "--initial-branch=main"], root);
  await run("git", ["config", "user.name", "Token Test"], root);
  await run("git", ["config", "user.email", "token-test@example.invalid"], root);
  await writeFile(join(root, "README.md"), "test repository\n");
  await run("git", ["add", ".gitignore", "README.md"], root);
  await run("git", ["commit", "-m", "initial"], root);
  await run("git", ["remote", "add", "origin", remote], root);
  await run("git", ["push", "--set-upstream", "origin", "main"], root);

  if (metadata !== "missing") {
    const vercelDir = join(root, ".vercel");
    await mkdir(vercelDir);
    if (metadata === "repo") {
      await writeFile(
        join(vercelDir, "repo.json"),
        JSON.stringify({
          remoteName: "origin",
          projects: [{ id: "prj_test", name: "test-project", directory: "." }],
        })
      );
    } else {
      await writeFile(
        join(vercelDir, "project.json"),
        JSON.stringify({ projectId: "prj_test", orgId: "team_test" })
      );
    }
  }

  await writeFile(
    join(bin, "vercel"),
    '#!/bin/sh\nif [ "$1" = "env" ]; then printf "env\\n" >> "$TEST_EVENTS"; printf "%s\\n" "$@" > "$TEST_VERCEL_ENV_ARGS"; cat > "$TEST_VERCEL_VALUE"; if [ "$TEST_VERCEL_UPDATE_FAIL" = 1 ]; then echo "update failed" >&2; exit 1; fi; elif [ "$1" = "--prod" ]; then printf "deploy\\n" >> "$TEST_EVENTS"; printf "%s\\n" "$@" > "$TEST_VERCEL_DEPLOY_ARGS"; if [ "$TEST_DEPLOY_FAIL" = 1 ]; then echo "deploy failed" >&2; exit 1; fi; fi\n'
  );
  await chmod(join(bin, "vercel"), 0o755);
  await writeFile(
    join(bin, "gh"),
    '#!/bin/sh\nprintf "github\\n" >> "$TEST_EVENTS"; printf "%s\\n" "$@" > "$TEST_GH_ARGS"; if [ "$TEST_GH_FAIL" = 1 ]; then echo "gh failed" >&2; exit 1; fi\n'
  );
  await chmod(join(bin, "gh"), 0o755);

  return {
    root,
    remote,
    envArgs: join(temp, "vercel-env-args"),
    tokenInput: join(temp, "vercel-token"),
    deployArgs: join(temp, "vercel-deploy-args"),
    ghArgs: join(temp, "gh-args"),
    events: join(temp, "events"),
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      TEST_VERCEL_ENV_ARGS: join(temp, "vercel-env-args"),
      TEST_VERCEL_VALUE: join(temp, "vercel-token"),
      TEST_VERCEL_DEPLOY_ARGS: join(temp, "vercel-deploy-args"),
      TEST_GH_ARGS: join(temp, "gh-args"),
      TEST_EVENTS: join(temp, "events"),
      TEST_VERCEL_UPDATE_FAIL: failVercelUpdate ? "1" : "0",
      TEST_DEPLOY_FAIL: failDeployment ? "1" : "0",
      TEST_GH_FAIL: failGitHub ? "1" : "0",
      FORCE_COLOR: forceColor ? "1" : "0",
    },
  };
}

async function runDeployment(
  t: TestContext,
  options: SetupOptions = {},
  {
    input = "\n\n\n",
    branch,
    dirty = false,
  }: { input?: string; branch?: string; dirty?: boolean } = {}
) {
  const setup = await setupDeployment(t, options);
  if (branch) await run("git", ["checkout", "-b", branch], setup.root);
  if (dirty) await writeFile(join(setup.root, "uncommitted.txt"), "not committed\n");

  const child = spawn(process.execPath, ["--env-file=.env", script], {
    cwd: setup.root,
    env: setup.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill();
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  child.stdin.end(input);
  const [exitCode] = await once(child, "close");

  return {
    ...setup,
    stdout,
    stderr,
    exitCode,
    envArgs: await readFileIfPresent(setup.envArgs),
    tokenInput: await readFileIfPresent(setup.tokenInput),
    deployArgs: await readFileIfPresent(setup.deployArgs),
    ghArgs: await readFileIfPresent(setup.ghArgs),
    events: await readFileIfPresent(setup.events),
  };
}

async function readFileIfPresent(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

test("updates Vercel, deploys, and prompts for GitHub date after successful deployment", async (t) => {
  const result = await runDeployment(t);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /Linked Vercel project: test-project \(prj_test\)/);
  assert.match(result.stdout, /Production preflight passed/);
  assert.match(result.stderr, /Update the Vercel Production refresh-token secret now\? \[Y\/n\]/);
  assert.equal(
    result.envArgs,
    "env\nupdate\nSPOTIFY_REFRESH_TOKEN\n--environment\nproduction\n--type\nsecret\n--yes\n"
  );
  assert.equal(result.tokenInput, "refresh-token-value");
  assert.equal(result.deployArgs, "--prod\n--yes\n");
  assert.ok(result.ghArgs);
  assert.match(
    result.ghArgs,
    /^variable\nset\nSPOTIFY_AUTHORIZED_AT\n--body\n\d{4}-\d{2}-\d{2}\n$/
  );
  assert.equal(result.events, "env\ndeploy\ngithub\n");
});

test("colors statuses and prompts when terminal colors are enabled", async (t) => {
  const result = await runDeployment(t, { forceColor: true });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /\u001b\[[\d;]*mLinked Vercel project:/);
  assert.match(result.stdout, /\u001b\[[\d;]*mVercel Production deployment completed\./);
  assert.match(result.stderr, /\u001b\[[\d;]*mUpdate the Vercel Production/);
});

test("colors deployment errors red when terminal colors are enabled", async (t) => {
  const result = await runDeployment(t, { failDeployment: true, forceColor: true });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /\u001b\[[\d;]*mProduction token deployment failed:/);
});

test("supports legacy Vercel project.json metadata", async (t) => {
  const result = await runDeployment(t, { metadata: "project" });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /Linked Vercel project: prj_test \(prj_test\)/);
  assert.equal(result.events, "env\ndeploy\ngithub\n");
});

test("stops when the directory is not linked to Vercel", async (t) => {
  const result = await runDeployment(t, { metadata: "missing" });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /not linked to a Vercel project\. Run `vercel link`/);
  assert.equal(result.events, null);
});

test("skips production changes when the Vercel update is declined", async (t) => {
  const result = await runDeployment(t, {}, { input: "n\n" });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /Vercel update skipped/);
  assert.equal(result.events, null);
});

test("requires a clean worktree before Vercel changes", async (t) => {
  const result = await runDeployment(t, {}, { input: "\n", dirty: true });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /requires a clean working tree/);
  assert.equal(result.events, null);
});

test("requires the main branch before Vercel changes", async (t) => {
  const result = await runDeployment(t, {}, { input: "\n", branch: "feature" });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /allowed only from the main branch/);
  assert.equal(result.events, null);
});

test("requires local main to match the latest origin/main", async (t) => {
  const setup = await setupDeployment(t);
  const { stdout: head } = await run("git", ["rev-parse", "HEAD"], setup.root);
  const { stdout: tree } = await run("git", ["rev-parse", "HEAD^{tree}"], setup.root);
  const { stdout: newerHead } = await run(
    "git",
    ["commit-tree", tree.trim(), "-p", head.trim(), "-m", "advance remote main"],
    setup.root
  );
  await run("git", ["push", "origin", `${newerHead.trim()}:refs/heads/main`], setup.root);

  const child = spawn(process.execPath, ["--env-file=.env", script], {
    cwd: setup.root,
    env: setup.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill();
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  child.stdin.end("\n");
  const [exitCode] = await once(child, "close");
  assert.equal(exitCode, 1);
  assert.match(stderr, /Local main is not at the latest origin\/main revision/);
  assert.equal(await readFileIfPresent(setup.events), null);
});

test("does not deploy or update GitHub when the Vercel secret update fails", async (t) => {
  const result = await runDeployment(t, { failVercelUpdate: true });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /Vercel CLI exited with code 1/);
  assert.equal(result.events, "env\n");
  assert.equal(result.deployArgs, null);
  assert.equal(result.ghArgs, null);
});

test("does not update GitHub when deployment is declined", async (t) => {
  const result = await runDeployment(t, {}, { input: "\nn\n" });
  assert.equal(result.exitCode, 0);
  assert.equal(result.events, "env\n");
  assert.equal(result.deployArgs, null);
  assert.equal(result.ghArgs, null);
});

test("updates GitHub only after a successful deployment", async (t) => {
  const result = await runDeployment(t, { failDeployment: true });
  assert.equal(result.exitCode, 1);
  assert.equal(result.events, "env\ndeploy\n");
  assert.equal(result.ghArgs, null);
});

test("reports a GitHub update failure after deployment and gives a manual command", async (t) => {
  const result = await runDeployment(t, { failGitHub: true });
  assert.equal(result.exitCode, 1);
  assert.equal(result.events, "env\ndeploy\ngithub\n");
  assert.match(
    result.stderr,
    /Production deployed, but updating SPOTIFY_AUTHORIZED_AT on GitHub failed\. Run: gh variable set SPOTIFY_AUTHORIZED_AT --body \d{4}-\d{2}-\d{2}/
  );
});
