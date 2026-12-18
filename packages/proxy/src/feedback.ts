import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";

const repo = "robertn702/reasoning-router";
const ghRepo = `github.com/${repo}`;
const kinds = ["bug", "friction", "enhancement"] as const;
type Kind = (typeof kinds)[number];
const maxTitleChars = 72;

const usage = `reasoning-router feedback "<message>" [--kind ${kinds.join("|")}] [--title "..."] [--command "..."] [--post] [--dry-run] [--json]`;

export const feedbackHelp = `Feedback:
  ${usage}

  Drafts a GitHub issue on ${repo}. Use "-" as the message (or pipe stdin
  with no message) to read it from stdin. --kind defaults to friction.
  The context section records the package version, Node.js version, OS
  platform, and a timestamp. Automatic context metadata never collects
  environment variables or API keys, but the message, title, and --command
  are included, so review them before posting to keep secrets out. Remove
  terminal control sequences from pasted logs before submitting.

  GitHub issues are public, so feedback previews by default: it prints the
  title, body, a prefilled new-issue URL, and a ready-to-run gh command, and
  never runs gh or posts anything. --post submits the issue with the gh CLI
  (--dry-run overrides it). Agents and LLMs must not pass --post without
  explicit human confirmation.`;

export interface GhResult {
  code: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export interface FeedbackIo {
  stdin: AsyncIterable<Buffer | string> & { isTTY?: boolean };
  out: (text: string) => Promise<void>;
  err: (text: string) => Promise<void>;
  runGh: (args: string[], input: string) => Promise<GhResult>;
  now: () => Date;
}

export function runGh(args: string[], input: string): Promise<GhResult> {
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const child = spawn("gh", args, { stdio: ["pipe", "pipe", "pipe"] });
    const finish = (code: number | null, error?: Error): void =>
      resolve({
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
        ...(error && { error }),
      });
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.stdin.on("error", () => {});
    child.once("error", (error) => finish(null, error));
    child.once("close", (code) => finish(code));
    child.stdin.end(input);
  });
}

const write =
  (stream: NodeJS.WriteStream) =>
  (text: string): Promise<void> =>
    new Promise((resolve) => stream.write(text, () => resolve()));

function packageVersion(): string {
  const manifest = readFileSync(
    new URL("../package.json", import.meta.url),
    "utf8",
  );
  return z.object({ version: z.string() }).parse(JSON.parse(manifest)).version;
}

function defaultTitle(message: string): string {
  const firstLine = message.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const chars = Array.from(firstLine.trim());
  const text =
    chars.length > maxTitleChars
      ? `${chars.slice(0, maxTitleChars - 1).join("")}…`
      : chars.join("");
  return `proxy: ${text}`;
}

function buildBody(
  message: string,
  kind: Kind,
  command: string | undefined,
  now: Date,
): string {
  return [
    message,
    "",
    "## Context",
    "",
    "- Package: `@reasoning-router/proxy`",
    `- Version: ${packageVersion()}`,
    `- Kind: ${kind}`,
    ...(command ? [`- Command: \`${command}\``] : []),
    `- Node.js: ${process.version}`,
    `- OS: ${process.platform}`,
    `- Timestamp: ${now.toISOString()}`,
  ].join("\n");
}

const shellQuote = (text: string): string =>
  `'${text.replaceAll("'", `'\\''`)}'`;

// Keep pasted logs from rewriting the preview or disguising the shell command.
const hasControls = (text: string): boolean =>
  /[\p{Cc}\p{Bidi_Control}]/u.test(text.replace(/[\n\t]/g, ""));

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      kind: { type: "string", default: "friction" },
      title: { type: "string" },
      command: { type: "string" },
      post: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

async function readStdin(stdin: FeedbackIo["stdin"]): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function runFeedback(
  argv: string[],
  overrides: Partial<FeedbackIo> = {},
): Promise<number> {
  const io: FeedbackIo = {
    stdin: process.stdin,
    out: write(process.stdout),
    err: write(process.stderr),
    runGh,
    now: () => new Date(),
    ...overrides,
  };

  let json = false;
  const fail = async (
    code: number,
    message: string,
    newIssueUrl?: string,
  ): Promise<number> => {
    if (json) {
      await io.out(
        `${JSON.stringify({ ok: false, error: message, ...(newIssueUrl && { newIssueUrl }) })}\n`,
      );
    } else {
      await io.err(
        `${message}${newIssueUrl ? `\nFile it manually: ${newIssueUrl}` : ""}\n`,
      );
    }
    return code;
  };

  argv = argv.map((arg) => arg.replaceAll("\r\n", "\n"));
  if (argv.some(hasControls)) {
    json = argv.includes("--json");
    return fail(2, "Remove control characters from feedback arguments.");
  }
  const terminator = argv.indexOf("--");
  if (terminator !== -1 && argv.slice(terminator + 1).includes("--dry-run")) {
    json = argv.includes("--json");
    return fail(2, '--dry-run appeared after "--"; pass flags before "--"');
  }

  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    json = argv.includes("--json");
    const reason = error instanceof Error ? error.message : "invalid arguments";
    return fail(2, `${reason}\nUsage: ${usage}`);
  }
  const { values, positionals } = parsed;
  json = values.json;

  if (values.help) {
    await io.out(`${feedbackHelp}\n`);
    return 0;
  }

  const kind = kinds.find((k) => k === values.kind);
  if (!kind) {
    return fail(
      2,
      `Invalid --kind "${values.kind}": use ${kinds.join(", ")}.\nUsage: ${usage}`,
    );
  }

  const fromStdin =
    (positionals.length === 1 && positionals[0] === "-") ||
    (positionals.length === 0 && !io.stdin.isTTY);
  const message = (
    fromStdin ? await readStdin(io.stdin) : positionals.join(" ")
  )
    .replaceAll("\r\n", "\n")
    .trim();
  if (hasControls(message)) {
    return fail(2, "Remove control characters from feedback input.");
  }
  if (!message) {
    return fail(2, `A feedback message is required.\nUsage: ${usage}`);
  }

  const title = values.title?.trim() || defaultTitle(message);
  const body = buildBody(message, kind, values.command, io.now());
  const newIssueUrl = `https://${ghRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const ghArgs = ["issue", "create", "--repo", ghRepo, "--title", title];

  if (!values.post || values["dry-run"]) {
    const command = `printf '%s' ${shellQuote(body)} | gh issue create --repo ${ghRepo} --title ${shellQuote(title)} --body-file -`;
    if (json) {
      await io.out(
        `${JSON.stringify({ ok: true, posted: false, repo, title, body, newIssueUrl, command })}\n`,
      );
    } else {
      await io.out(
        `Preview only: nothing was posted. Issues on ${repo} are public.

Repo: ${repo}
Title: ${title}

${body}

Open the prefilled issue in a browser:
${newIssueUrl}

Or, after a human has reviewed it, post it with the GitHub CLI:
${command}
`,
      );
    }
    return 0;
  }

  const result = await io.runGh([...ghArgs, "--body-file", "-"], body);
  if (result.error || result.code !== 0) {
    const missing =
      result.error && "code" in result.error && result.error.code === "ENOENT";
    const reason = missing
      ? "The GitHub CLI (gh) was not found. Install it from https://cli.github.com and run `gh auth login`."
      : `gh issue create failed${result.error ? `: ${result.error.message}` : ` (exit ${result.code})`}.${result.stderr.trim() ? `\n${result.stderr.trim()}` : ""}`;
    return fail(1, reason, newIssueUrl);
  }

  const url = result.stdout.trim().split(/\r?\n/).at(-1)?.trim() ?? "";
  await io.out(
    json
      ? `${JSON.stringify({ ok: true, posted: true, repo, title, url })}\n`
      : `${url}\n`,
  );
  return 0;
}
