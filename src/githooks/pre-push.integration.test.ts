import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const hookPath = fileURLToPath(
  new URL("../../.githooks/pre-push", import.meta.url),
);

const stubScript = `#!/bin/sh
if [ "$1" = "vitest" ] && [ "$2" = "list" ]; then
  cat "$STUB_DIRECTORY/list-output.txt"
  exit "$STUB_LIST_EXIT_CODE"
fi
if [ "$1" = "vitest" ] && [ "$2" = "run" ]; then
  echo "$@" > "$STUB_DIRECTORY/run-arguments.txt"
  exit "$STUB_RUN_EXIT_CODE"
fi
exit 0
`;

type HookCase = {
  name: string;
  listOutput: string;
  listExitCode: number;
  runExitCode: number;
  expected: {
    exitCode: number;
    runArguments: string | null;
    reportsNothingToRun: boolean;
  };
};

const hookCases: HookCase[] = [
  {
    name: "runs the related unit files and leaves out the runtime test",
    listOutput:
      "[unit] src/a.test.ts\n[unit] src/worker/apiRouteLocalRuntime.test.ts\n[unit] src/b.test.ts\n",
    listExitCode: 0,
    runExitCode: 0,
    expected: {
      exitCode: 0,
      runArguments: "vitest run --project unit src/a.test.ts src/b.test.ts",
      reportsNothingToRun: false,
    },
  },
  {
    name: "reports nothing to run when no unit file is related",
    listOutput: "",
    listExitCode: 0,
    runExitCode: 0,
    expected: {
      exitCode: 0,
      runArguments: null,
      reportsNothingToRun: true,
    },
  },
  {
    name: "fails without reporting nothing to run when vitest list fails",
    listOutput: "",
    listExitCode: 1,
    runExitCode: 0,
    expected: {
      exitCode: 1,
      runArguments: null,
      reportsNothingToRun: false,
    },
  },
  {
    name: "fails when a vitest list line lacks the unit prefix",
    listOutput: "src/a.test.ts\n",
    listExitCode: 0,
    runExitCode: 0,
    expected: {
      exitCode: 1,
      runArguments: null,
      reportsNothingToRun: false,
    },
  },
  {
    name: "fails when the related unit run fails",
    listOutput: "[unit] src/a.test.ts\n",
    listExitCode: 0,
    runExitCode: 1,
    expected: {
      exitCode: 1,
      runArguments: "vitest run --project unit src/a.test.ts",
      reportsNothingToRun: false,
    },
  },
];

const runHookWithStubs = (hookCase: HookCase) => {
  const stubDirectory = mkdtempSync(join(tmpdir(), "pre-push-hook-test-"));
  try {
    writeFileSync(join(stubDirectory, "list-output.txt"), hookCase.listOutput);
    for (const name of ["npm", "npx"]) {
      const stubPath = join(stubDirectory, name);
      writeFileSync(stubPath, stubScript);
      chmodSync(stubPath, 0o755);
    }
    const result = spawnSync("sh", [hookPath], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${stubDirectory}:${process.env.PATH ?? ""}`,
        STUB_DIRECTORY: stubDirectory,
        STUB_LIST_EXIT_CODE: String(hookCase.listExitCode),
        STUB_RUN_EXIT_CODE: String(hookCase.runExitCode),
      },
    });
    const runArgumentsPath = join(stubDirectory, "run-arguments.txt");
    return {
      exitCode: result.status,
      output: `${result.stdout}${result.stderr}`,
      runArguments: existsSync(runArgumentsPath)
        ? readFileSync(runArgumentsPath, "utf8").trim()
        : null,
    };
  } finally {
    rmSync(stubDirectory, { recursive: true, force: true });
  }
};

describe("pre-push hook", () => {
  it("executes the hook and reports its exit code, the unit run it starts and whether it reports nothing to run", () => {
    const actual = hookCases.map((hookCase) => {
      const result = runHookWithStubs(hookCase);
      return {
        name: hookCase.name,
        exitCode: result.exitCode,
        runArguments: result.runArguments,
        reportsNothingToRun: result.output.includes(
          "pre-push: no related unit test to run",
        ),
      };
    });
    const expected = hookCases.map((hookCase) => ({
      name: hookCase.name,
      exitCode: hookCase.expected.exitCode,
      runArguments: hookCase.expected.runArguments,
      reportsNothingToRun: hookCase.expected.reportsNothingToRun,
    }));
    expect(actual).toEqual(expected);
  });
});
