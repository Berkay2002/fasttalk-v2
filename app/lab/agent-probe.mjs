// Exercise only ACP initialization, without creating an agent session or sending a prompt.
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { resolve } from "node:path";
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
} from "@agentclientprotocol/sdk";
import assert from "node:assert/strict";
const prefix =
  process.argv[2] ??
  process.env.NPM_CONFIG_PREFIX ??
  resolve(process.env.APPDATA, "npm");
for (const pkg of ["claude-agent-acp", "codex-acp"]) {
  const child = spawn(
    process.execPath,
    [
      resolve(
        prefix,
        "node_modules/@agentclientprotocol",
        pkg,
        "dist/index.js",
      ),
    ],
    { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
  );
  const conn = client().connect(
    ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)),
  );
  try {
    const reply = await conn.agent.request(
      "initialize",
      {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: "fasttalk", version: "0.1.0" },
      },
      {
        cancellationSignal: AbortSignal.timeout(20000),
        stopWaitingOnCancel: true,
      },
    );
    assert.equal(reply.protocolVersion, PROTOCOL_VERSION);
    console.log(
      pkg,
      reply.agentInfo?.version,
      "ACP",
      reply.protocolVersion,
      "image input",
      !!reply.agentCapabilities?.promptCapabilities?.image,
    );
  } finally {
    conn.close();
    child.kill();
  }
}
