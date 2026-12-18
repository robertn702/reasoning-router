import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  type FeedbackIo,
  feedbackHelp,
  type GhResult,
  runFeedback,
} from "../src/feedback.js";

const repo = "robertn702/reasoning-router";
const issueUrl = `https://github.com/${repo}/issues/7`;

function setup(options: { stdin?: string; gh?: Partial<GhResult> } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const ghCalls: { args: string[]; input: string }[] = [];
  const io: Partial<FeedbackIo> = {
    stdin: Readable.from(options.stdin === undefined ? [] : [options.stdin]),
    out: async (text) => {
      out.push(text);
    },
    err: async (text) => {
      err.push(text);
    },
    runGh: async (args, input) => {
      ghCalls.push({ args, input });
      return { code: 0, stdout: `${issueUrl}\n`, stderr: "", ...options.gh };
    },
    now: () => new Date("2026-01-02T03:04:05.000Z"),
  };
  return { run: (argv: string[]) => runFeedback(argv, io), out, err, ghCalls };
}

describe("feedback preview (default)", () => {
  it("never calls gh and prints a prefilled URL that decodes to the title and body", async () => {
    const h = setup();
    const code = await h.run([
      "Setup",
      "was",
      "confusing",
      "--kind",
      "bug",
      "--command",
      "reasoning-router --help",
    ]);
    expect(code).toBe(0);
    expect(h.ghCalls).toEqual([]);
    const text = h.out.join("");
    expect(text).toContain("Preview only");
    expect(text).toContain(repo);

    const url = text.split("\n").find((l) => l.includes("/issues/new?"));
    expect(url).toBeDefined();
    const parsed = new URL(url ?? "");
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      `https://github.com/${repo}/issues/new`,
    );
    expect(parsed.searchParams.get("title")).toBe("proxy: Setup was confusing");
    const body = parsed.searchParams.get("body") ?? "";
    expect(body.startsWith("Setup was confusing\n\n## Context")).toBe(true);
    expect(body).toContain("- Package: `@reasoning-router/proxy`");
    expect(body).toMatch(/- Version: \d+\.\d+\.\d+/);
    expect(body).toContain("- Kind: bug");
    expect(body).toContain("- Command: `reasoning-router --help`");
    expect(body).toContain(`- Node.js: ${process.version}`);
    expect(body).toContain(`- OS: ${process.platform}`);
    expect(body).toContain("- Timestamp: 2026-01-02T03:04:05.000Z");
    expect(text).toContain(`gh issue create --repo github.com/${repo} --title`);
  });

  it("emits posted:false JSON, also when --post is combined with --dry-run", async () => {
    for (const flags of [["--json"], ["--json", "--post", "--dry-run"]]) {
      const h = setup();
      expect(await h.run(["hello", ...flags])).toBe(0);
      expect(h.ghCalls).toEqual([]);
      const result = JSON.parse(h.out.join(""));
      expect(result).toMatchObject({
        ok: true,
        posted: false,
        repo,
        title: "proxy: hello",
      });
      expect(result.body).toContain("## Context");
      expect(new URL(result.newIssueUrl).searchParams.get("body")).toBe(
        result.body,
      );
      expect(result.command).toBe(
        `printf '%s' '${result.body}' | gh issue create --repo github.com/${repo} --title 'proxy: hello' --body-file -`,
      );
    }
  });

  it("uses --title as given, truncates the default to 72 characters, and defaults kind to friction", async () => {
    const h = setup();
    await h.run(["--json", "--title", "Custom", "x"]);
    expect(JSON.parse(h.out.join("")).title).toBe("Custom");
    expect(JSON.parse(h.out.join("")).body).toContain("- Kind: friction");

    const long = setup();
    await long.run(["--json", `${"a".repeat(100)}\nsecond line`]);
    const title: string = JSON.parse(long.out.join("")).title;
    expect(title).toBe(`proxy: ${"a".repeat(71)}…`);
    expect(Array.from(title.slice("proxy: ".length))).toHaveLength(72);
  });

  it("does not include environment variables", async () => {
    process.env.REASONING_ROUTER_UPSTREAM_API_KEY = "sk-secret-value";
    try {
      const h = setup();
      await h.run(["--json", "hello"]);
      expect(h.out.join("")).not.toContain("sk-secret-value");
    } finally {
      delete process.env.REASONING_ROUTER_UPSTREAM_API_KEY;
    }
  });
});

describe("feedback --post", () => {
  it("runs gh with the exact args, sends the body on stdin, and returns the URL", async () => {
    const h = setup();
    expect(await h.run(["Docs gap", "--post", "--kind", "enhancement"])).toBe(
      0,
    );
    expect(h.ghCalls).toHaveLength(1);
    const [call] = h.ghCalls;
    expect(call?.args).toEqual([
      "issue",
      "create",
      "--repo",
      `github.com/${repo}`,
      "--title",
      "proxy: Docs gap",
      "--body-file",
      "-",
    ]);
    expect(call?.input.startsWith("Docs gap\n\n## Context")).toBe(true);
    expect(call?.input).toContain("- Kind: enhancement");
    expect(h.out.join("")).toBe(`${issueUrl}\n`);
  });

  it("returns { posted: true } JSON", async () => {
    const h = setup();
    expect(await h.run(["--post", "--json", "--title", "T", "msg"])).toBe(0);
    expect(JSON.parse(h.out.join(""))).toEqual({
      ok: true,
      posted: true,
      repo,
      title: "T",
      url: issueUrl,
    });
  });

  it("exits 1 with the fallback URL when gh is missing", async () => {
    const missing = Object.assign(new Error("spawn gh ENOENT"), {
      code: "ENOENT",
    });
    const h = setup({ gh: { code: null, error: missing } });
    expect(await h.run(["msg", "--post"])).toBe(1);
    const text = h.err.join("");
    expect(text).toContain("cli.github.com");
    expect(text).toContain(`https://github.com/${repo}/issues/new?title=`);
    expect(h.out).toEqual([]);
  });

  it("exits 1 with gh's stderr and the fallback URL when gh fails, including --json", async () => {
    const failing = { code: 1, stdout: "", stderr: "not logged in" };
    const h = setup({ gh: failing });
    expect(await h.run(["msg", "--post"])).toBe(1);
    expect(h.err.join("")).toContain("not logged in");
    expect(h.err.join("")).toContain("/issues/new?title=");

    const j = setup({ gh: failing });
    expect(await j.run(["msg", "--post", "--json"])).toBe(1);
    const result = JSON.parse(j.out.join(""));
    expect(result.ok).toBe(false);
    expect(result.newIssueUrl).toContain("/issues/new?title=");
  });
});

describe("feedback input handling", () => {
  it("rejects terminal controls before previewing or posting", async () => {
    for (const args of [
      ["-"],
      ["-", "--post"],
      ["msg", "--title", "a\rb"],
      ["msg", "--command", "\x1b[2J"],
    ]) {
      const h = setup({ stdin: "start\x1b[2Jend" });
      expect(await h.run(args)).toBe(2);
      expect(h.out).toEqual([]);
      expect(h.err.join("")).toContain("Remove control characters");
      expect(h.ghCalls).toEqual([]);
    }
  });

  it("exits 2 for an empty message, an invalid kind, or an unknown option", async () => {
    for (const argv of [
      ["   "],
      [],
      ["msg", "--kind", "nope"],
      ["msg", "--nope"],
    ]) {
      const h = setup({ stdin: "" });
      expect(await h.run(argv)).toBe(2);
      expect(h.err.join("")).toContain("Usage: reasoning-router feedback");
      expect(h.ghCalls).toEqual([]);
    }
  });

  it("reads UTF-8 from stdin for `-` and for empty args on a non-TTY", async () => {
    for (const argv of [["-", "--json"], ["--json"]]) {
      const h = setup({ stdin: "héllo ✓\nsecond\n" });
      expect(await h.run(argv)).toBe(0);
      const result = JSON.parse(h.out.join(""));
      expect(result.title).toBe("proxy: héllo ✓");
      expect(result.body.startsWith("héllo ✓\nsecond\n\n## Context")).toBe(
        true,
      );
    }
  });

  it("exits 2 when stdin is empty", async () => {
    const h = setup({ stdin: "\n  \n" });
    expect(await h.run(["-"])).toBe(2);
  });
});

describe("feedback help", () => {
  it("states that it previews by default and agents must not --post without confirmation", () => {
    expect(feedbackHelp).toContain("previews by default");
    expect(feedbackHelp).toContain("public");
    expect(feedbackHelp).toMatch(
      /Agents and LLMs must not pass --post without\s+explicit human confirmation/,
    );
  });
});

describe("feedback help and the -- terminator", () => {
  it("prints feedback help for --help and -h instead of drafting a message", async () => {
    for (const flag of ["--help", "-h"]) {
      const h = setup({ stdin: "ignored" });
      expect(await h.run([flag])).toBe(0);
      expect(h.out.join("")).toContain(feedbackHelp);
      expect(h.out.join("")).not.toContain("Preview only");
      expect(h.err).toEqual([]);
      expect(h.ghCalls).toEqual([]);
    }
  });

  it('drafts flags after "--" as the message', async () => {
    const h = setup();
    expect(await h.run(["--json", "--", "--help"])).toBe(0);
    const result = JSON.parse(h.out.join(""));
    expect(result.title).toBe("proxy: --help");
    expect(result.body.startsWith("--help\n\n## Context")).toBe(true);
    expect(h.ghCalls).toEqual([]);
  });

  it('exits 2 when --dry-run appears after "--"', async () => {
    const h = setup();
    expect(await h.run(["msg", "--", "--dry-run"])).toBe(2);
    expect(h.err.join("")).toContain(
      '--dry-run appeared after "--"; pass flags before "--"',
    );
    expect(h.ghCalls).toEqual([]);

    const j = setup();
    expect(await j.run(["msg", "--json", "--", "--dry-run"])).toBe(2);
    expect(JSON.parse(j.out.join(""))).toMatchObject({ ok: false });
  });
});

describe("feedback with a fake gh on PATH", () => {
  const originalPath = process.env.PATH;
  afterEach(() => {
    process.env.PATH = originalPath;
  });

  function fakeGh(): string {
    const dir = mkdtempSync(join(tmpdir(), "rr-feedback-"));
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const script = join(bin, "gh");
    writeFileSync(
      script,
      `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/stdin"\necho ${issueUrl}\n`,
      { mode: 0o755 },
    );
    process.env.PATH = `${bin}:/usr/bin:/bin`;
    return dir;
  }

  const io = (out: string[]): Partial<FeedbackIo> => ({
    out: async (text) => {
      out.push(text);
    },
    err: async () => {},
  });

  it("spawns the real gh runner only with --post", async () => {
    const dir = fakeGh();
    const out: string[] = [];
    expect(await runFeedback(["preview me"], io(out))).toBe(0);
    expect(() => readFileSync(join(dir, "args"))).toThrow();

    expect(await runFeedback(["post me", "--post"], io(out))).toBe(0);
    expect(readFileSync(join(dir, "args"), "utf8").split("\n")).toEqual([
      "issue",
      "create",
      "--repo",
      `github.com/${repo}`,
      "--title",
      "proxy: post me",
      "--body-file",
      "-",
      "",
    ]);
    expect(readFileSync(join(dir, "stdin"), "utf8")).toContain(
      "post me\n\n## Context",
    );
    expect(out.at(-1)).toBe(`${issueUrl}\n`);
  });

  it("exits 1 with a fallback when gh is not installed", async () => {
    const empty = mkdtempSync(join(tmpdir(), "rr-feedback-empty-"));
    process.env.PATH = empty;
    const err: string[] = [];
    const code = await runFeedback(["msg", "--post"], {
      err: async (text) => {
        err.push(text);
      },
    });
    expect(code).toBe(1);
    expect(err.join("")).toContain("/issues/new?title=");
  });
});
