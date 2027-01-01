import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const localConfigPath = resolve(repositoryRoot, "wrangler.local.jsonc");
const spaIndexMarker = "SPA_INDEX_MARKER";

let temporaryRoot: string;
let workerProcess: ChildProcess | undefined;
let workerPort: number;

const getFreePort = async (): Promise<number> => {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolvePromise());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("The free-port listener did not expose a TCP address.");
  }
  const port = address.port;
  await new Promise<void>((resolvePromise, reject) => {
    server.close((error) => (error ? reject(error) : resolvePromise()));
  });
  return port;
};

const waitForWorkerReady = (process: ChildProcess): Promise<void> =>
  new Promise((resolvePromise, reject) => {
    let output = "";
    const timeout = setTimeout(() => {
      reject(new Error(`Worker did not become ready. Output:\n${output}`));
    }, 120000);

    const onData = (chunk: Buffer | string) => {
      output += chunk.toString();
      if (/Ready on\s+http:\/\/127\.0\.0\.1:\d+/.test(output)) {
        clearTimeout(timeout);
        resolvePromise();
      }
    };

    process.stdout?.on("data", onData);
    process.stderr?.on("data", onData);
    process.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    process.once("exit", (code, signal) => {
      if (code !== 0) {
        clearTimeout(timeout);
        reject(
          new Error(`Worker exited before becoming ready: ${code ?? signal}`),
        );
      }
    });
  });

describe("API routes through a local Worker runtime", () => {
  beforeAll(async () => {
    temporaryRoot = await mkdtemp(join(tmpdir(), "api-route-local-runtime-"));
    const assetsDirectory = join(temporaryRoot, "assets");
    await mkdir(assetsDirectory);
    await writeFile(
      join(assetsDirectory, "index.html"),
      `<html><body>${spaIndexMarker}</body></html>`,
    );
    const config = unstable_readConfig({ config: localConfigPath });
    delete config.ai;
    config.assets = {
      ...config.assets,
      directory: assetsDirectory,
    };
    const temporaryConfigPath = join(temporaryRoot, "wrangler.local.jsonc");
    await writeFile(
      temporaryConfigPath,
      `${JSON.stringify(config, null, 2)}\n`,
    );

    workerPort = await getFreePort();
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !key.startsWith("CLOUDFLARE_"),
      ),
    );
    environment.WRANGLER_SEND_METRICS = "false";
    workerProcess = spawn(
      "npx",
      [
        "wrangler",
        "dev",
        "--config",
        temporaryConfigPath,
        "--local",
        "--ip",
        "127.0.0.1",
        "--port",
        String(workerPort),
      ],
      { cwd: repositoryRoot, detached: true, env: environment },
    );
    await waitForWorkerReady(workerProcess);
  }, 120000);

  afterAll(async () => {
    if (workerProcess?.pid) {
      try {
        process.kill(-workerProcess.pid, "SIGTERM");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
          throw error;
        }
      }
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  }, 120000);

  it("routes API navigation to the Worker instead of the SPA asset", async () => {
    const response = await new Promise<{
      status: number;
      contentType: string;
      body: string;
    }>((resolvePromise, reject) => {
      const request = get(
        `http://127.0.0.1:${workerPort}/api/change-requests/test-id/output`,
        {
          headers: {
            Accept: "text/html,application/xhtml+xml",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
          },
        },
        (response) => {
          const chunks: string[] = [];
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => chunks.push(chunk));
          response.once("error", reject);
          response.once("end", () => {
            const contentTypeHeader = response.headers["content-type"];
            resolvePromise({
              status: response.statusCode ?? 0,
              contentType: Array.isArray(contentTypeHeader)
                ? contentTypeHeader.join(",")
                : (contentTypeHeader ?? ""),
              body: chunks.join(""),
            });
          });
        },
      );
      request.once("error", reject);
    });

    expect(
      response.status,
      `status=${response.status} content-type=${response.contentType}`,
    ).toBe(401);
    expect(response.contentType.startsWith("application/json")).toBe(true);
    expect(response.body).not.toContain(spaIndexMarker);
  }, 120000);
});
