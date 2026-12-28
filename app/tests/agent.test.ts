import test from "node:test";
import assert from "node:assert/strict";
import { connectAgent } from "../src/jarvis/agent.ts";
import { emptyBook, parseBook } from "../src/jarvis/memory.ts";

test("old notebooks keep local chat by default", () => {
  const { workspaces, ...book } = emptyBook();
  assert.deepEqual(parseBook(JSON.stringify(book)).workspaces, []);
});

function peer(version = 1, saved = false, notice?: (message: string) => void) {
  const messages: any[] = [];
  let push: (msg: any) => void;
  const readable = new ReadableStream({
    start(c) {
      push = (msg) => c.enqueue({ jsonrpc: "2.0", ...msg });
    },
  });
  const writable = new WritableStream({
    write(msg: any) {
      messages.push(msg);
      if (msg.method === "initialize")
        push({
          id: msg.id,
          result: {
            protocolVersion: version,
            agentCapabilities: saved
              ? { loadSession: true, sessionCapabilities: { list: {} } }
              : {},
          },
        });
      if (msg.method === "session/list")
        push({
          id: msg.id,
          result: {
            sessions: [
              { sessionId: "alpha", cwd: "c:/example/", title: "Saved" },
              { sessionId: "other", cwd: "C:/Elsewhere" },
            ],
            nextCursor: "next",
          },
        });
      if (msg.method === "session/load") {
        push({
          method: "session/update",
          params: {
            sessionId: "alpha",
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "old" },
            },
          },
        });
        push({ id: msg.id, result: {} });
      }
      if (msg.method === "session/new")
        push({ id: msg.id, result: { sessionId: "alpha" } });
      if (msg.method === "session/prompt") {
        if (msg.params.prompt[0].text === "check tools")
          for (const update of [
            {
              sessionUpdate: "tool_call",
              toolCallId: "a",
              title: "secret",
              kind: "read",
              status: "in_progress",
            },
            {
              sessionUpdate: "tool_call_update",
              toolCallId: "a",
              status: "completed",
              rawOutput: "secret",
            },
            {
              sessionUpdate: "tool_call_update",
              toolCallId: "a",
              title: "secret",
            },
            {
              sessionUpdate: "tool_call",
              toolCallId: "b",
              title: "secret",
              kind: "read",
              status: "completed",
            },
            {
              sessionUpdate: "tool_call",
              toolCallId: "c",
              title: "secret",
              kind: "execute",
              status: "pending",
            },
          ])
            push({
              method: "session/update",
              params: { sessionId: "alpha", update },
            });
        if (notice)
          for (const sessionId of ["other", "alpha"])
            push({
              method: "session/update",
              params: {
                sessionId,
                update: {
                  sessionUpdate: "notice",
                  severity: "warning",
                  title: "Model metadata unavailable",
                  description: "Using defaults",
                },
              },
            });
        push({
          method: "session/update",
          params: {
            sessionId:
              msg.params.prompt[0].text === "failed" ? "alpha" : "other",
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: "lookup",
              status: "failed",
            },
          },
        });
        for (const [sessionId, type, text] of [
          ["other", "agent_message_chunk", "wrong"],
          ["alpha", "agent_thought_chunk", "hidden"],
          ["alpha", "agent_message_chunk", "reply"],
        ]) {
          push({
            method: "session/update",
            params: {
              sessionId,
              update: { sessionUpdate: type, content: { type: "text", text } },
            },
          });
        }
        push({ id: msg.id, result: { stopReason: "end_turn" } });
      }
    },
  });
  const agent = connectAgent(
    { readable, writable },
    "C:/Example",
    () => {},
    () => {},
    undefined,
    notice,
  );
  return { agent, messages };
}
test("agent receives only this prompt and uses the selected working directory for both turns", async () => {
  const { agent, messages } = peer();
  try {
    assert.equal((await agent.ask({ question: "first" })).text, "reply");
    assert.equal((await agent.ask({ question: "second" })).text, "reply");
    assert.deepEqual(
      messages.map((m) => m.method),
      ["initialize", "session/new", "session/prompt", "session/prompt"],
    );
    assert.deepEqual(messages[1].params, { cwd: "C:/Example", mcpServers: [] });
    assert.deepEqual(messages[3].params, {
      sessionId: "alpha",
      prompt: [{ type: "text", text: "second" }],
    });
  } finally {
    agent.close();
  }
});
test("an incompatible agent never gets the project folder or prompt", async () => {
  const { agent, messages } = peer(10);
  try {
    await assert.rejects(
      agent.ask({ question: "private" }),
      /Incompatible ACP/,
    );
    assert.deepEqual(
      messages.map((m) => m.method),
      ["initialize"],
    );
  } finally {
    agent.close();
  }
});

test("a failed tool is reported with the answer and never leaks into another turn", async () => {
  const { agent } = peer();
  try {
    const failed = await agent.ask({ question: "failed" });
    assert.equal(failed.failedTool, true);
    assert.equal(failed.toolReport, "tool failed");
    const result = await agent.ask({ question: "check tools" });
    assert.equal(result.toolReport, "2 × read completed, execute unconfirmed");
    assert.equal(result.text, "reply");
    const normal = await agent.ask({ question: "normal" });
    assert.equal(normal.failedTool, false);
    assert.equal(normal.toolReport, "");
  } finally {
    agent.close();
  }
});

test("saved sessions reuse one connection and suppress cross-folder listings and replay", async () => {
  const { agent, messages } = peer(1, true);
  try {
    const page = await agent.list();
    assert.deepEqual(
      page.sessions.map((s) => s.sessionId),
      ["alpha"],
    );
    await agent.list(page.nextCursor ?? undefined);
    assert.equal(messages[2].params.cursor, "next");
    await agent.load("alpha");
    assert.equal(agent.sessionId, "alpha");
    assert.equal((await agent.ask({ question: "continue" })).text, "reply");
    assert.deepEqual(
      messages.map((m) => m.method),
      [
        "initialize",
        "session/list",
        "session/list",
        "session/load",
        "session/prompt",
      ],
    );
    await assert.rejects(agent.load("other"));
  } finally {
    agent.close();
  }
});
test("unsupported history never creates a replacement conversation", async () => {
  const { agent, messages } = peer();
  try {
    await assert.rejects(agent.list(), /cannot list/);
    await assert.rejects(agent.load("alpha"));
    assert.deepEqual(
      messages.map((m) => m.method),
      ["initialize"],
    );
  } finally {
    agent.close();
  }
});

test("ACP runtime notices are visible separately from spoken replies and handoffs", async () => {
  const notices: string[] = [];
  const { agent, messages } = peer(1, false, (s) => notices.push(s));
  try {
    const reply = await agent.ask({ question: "check" });
    assert.deepEqual(messages[0].params.clientCapabilities.session.notices, {});
    assert.deepEqual(notices, [
      "warning · Model metadata unavailable\nUsing defaults",
    ]);
    assert.equal(reply.text, "reply");
  } finally {
    agent.close();
  }
});
