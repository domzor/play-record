import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { error as reportError, info, success } from "./terminal/output.mjs";
import { createPrompter } from "./terminal/prompt.mjs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = resolve(process.cwd());
const token = process.env.SPOTIFY_REFRESH_TOKEN;

if (typeof token !== "string" || token.length === 0) {
  reportError("SPOTIFY_REFRESH_TOKEN must be set in .env. Run `npm run token` first.");
  process.exit(1);
}

async function readLinkFile(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(
      `Could not read Vercel link metadata at ${path}. Run \`vercel link\` to fix it.`
    );
  }
}

async function linkedProject() {
  const repoPath = resolve(root, ".vercel/repo.json");
  const repo = await readLinkFile(repoPath);
  if (repo) {
    if (!Array.isArray(repo.projects)) {
      throw new Error(
        `Vercel link metadata at ${repoPath} is invalid. Run \`vercel link\` to fix it.`
      );
    }

    const matches = repo.projects.filter(
      (project) =>
        typeof project.directory === "string" && resolve(root, project.directory) === root
    );
    if (matches.length !== 1 || !matches[0].id || !matches[0].name) {
      throw new Error(
        `Could not identify exactly one Vercel project linked to this directory. Run \`vercel link\` to fix it.`
      );
    }
    return { id: matches[0].id, name: matches[0].name };
  }

  const projectPath = resolve(root, ".vercel/project.json");
  const project = await readLinkFile(projectPath);
  if (project && typeof project.projectId === "string" && typeof project.orgId === "string") {
    return { id: project.projectId, name: project.projectId };
  }

  throw new Error("This directory is not linked to a Vercel project. Run `vercel link` and retry.");
}

async function runGit(args, failureMessage) {
  try {
    return await execFileAsync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1024 * 1024,
    });
  } catch {
    throw new Error(failureMessage);
  }
}

async function verifyProductionRevision() {
  const { stdout: gitRoot } = await runGit(
    ["rev-parse", "--show-toplevel"],
    "Could not identify the Git repository root."
  );
  if (resolve(gitRoot.trim()) !== root) {
    throw new Error("Run `npm run token:deploy` from the repository root.");
  }

  const { stdout: branch } = await runGit(
    ["branch", "--show-current"],
    "Could not determine the current Git branch."
  );
  if (branch.trim() !== "main") {
    throw new Error("Production deployment is allowed only from the main branch.");
  }

  const { stdout: status } = await runGit(
    ["status", "--porcelain", "--untracked-files=normal"],
    "Could not check the Git working tree."
  );
  if (status.trim()) {
    throw new Error(
      "Production deployment requires a clean working tree. Commit or stash changes first."
    );
  }

  await runGit(
    ["fetch", "origin", "main"],
    "Could not fetch origin/main. Check the origin remote and try again."
  );
  const [{ stdout: head }, { stdout: remoteHead }] = await Promise.all([
    runGit(["rev-parse", "HEAD"], "Could not determine the current commit."),
    runGit(["rev-parse", "FETCH_HEAD"], "Could not determine the fetched origin/main commit."),
  ]);
  if (head.trim() !== remoteHead.trim()) {
    throw new Error("Local main is not at the latest origin/main revision. Update main and retry.");
  }

  info(`Production preflight passed: clean main at origin/main (${head.trim().slice(0, 7)}).`);
}

function runVercel(args, input) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("vercel", args, {
      stdio:
        input === undefined ? ["ignore", "inherit", "inherit"] : ["pipe", "inherit", "inherit"],
    });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolvePromise();
      } else {
        reject(
          new Error(
            `Vercel CLI exited ${signal ? `after signal ${signal}` : `with code ${code ?? "unknown"}`}.`
          )
        );
      }
    });
    if (input !== undefined) {
      child.stdin.once("error", reject);
      child.stdin.end(input);
    }
  });
}

function authorizationDate() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function githubCommand(date) {
  return `gh variable set SPOTIFY_AUTHORIZED_AT --body ${date}`;
}

const prompter = createPrompter();

async function main() {
  const project = await linkedProject();
  info(`Linked Vercel project: ${project.name} (${project.id}).\n`);
  await verifyProductionRevision();

  if (!(await prompter.ask("Update the Vercel Production refresh-token secret now? [Y/n] "))) {
    info("Vercel update skipped; no deployment or GitHub date update was made.");
    return;
  }

  await runVercel(
    [
      "env",
      "update",
      "SPOTIFY_REFRESH_TOKEN",
      "--environment",
      "production",
      "--type",
      "secret",
      "--yes",
    ],
    token
  );
  success("Vercel Production refresh-token secret updated.\n");

  if (!(await prompter.ask("Deploy this Production environment now? [Y/n] "))) {
    info("Deployment skipped; no GitHub date update was made.");
    return;
  }

  await runVercel(["--prod", "--yes"]);
  success("Vercel Production deployment completed.\n");

  const date = authorizationDate();
  if (await prompter.ask("Update the GitHub authorization date now? [Y/n] ")) {
    try {
      await execFileAsync("gh", ["variable", "set", "SPOTIFY_AUTHORIZED_AT", "--body", date]);
      success(`GitHub variable SPOTIFY_AUTHORIZED_AT updated to ${date}.`);
    } catch {
      throw new Error(
        `Production deployed, but updating SPOTIFY_AUTHORIZED_AT on GitHub failed. Run: ${githubCommand(date)}`
      );
    }
  } else {
    info(`GitHub date not updated. After deployment, run:\n${githubCommand(date)}`);
  }
}

try {
  await main();
} catch (error) {
  reportError(`Production token deployment failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  prompter.close();
}
