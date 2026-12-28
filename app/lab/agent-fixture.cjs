// Deterministic local peer for the Windows transport test. No network or tools.
const lines = require("node:readline").createInterface({
  input: process.stdin,
});
const send = (body) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...body }) + "\n");
let current = "work";
let turns = 0,
  pending;
const config = (currentValue) => [
  {
    id: "model",
    category: "model",
    name: "Session model",
    type: "select",
    currentValue,
    options: [
      {
        group: "demo",
        name: "Local",
        options: [
          { value: "quick", name: "Quick" },
          { value: "deep", name: "Thorough" },
        ],
      },
    ],
  },
];
const answer = (id, text) => {
  for (const piece of ["Reply ", text])
    send({
      method: "session/update",
      params: {
        sessionId: current,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: piece },
        },
      },
    });
  send({ id, result: { stopReason: "end_turn" } });
};
lines.on("line", (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (method === "initialize")
    send({
      id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: { list: {} },
          promptCapabilities: { image: __dirname.includes("claude-agent-acp") },
        },
      },
    });
  if (method === "session/list") {
    require("node:assert/strict").equal(params.cwd, process.cwd());
    send({
      id,
      result: {
        sessions: [
          { sessionId: "work", cwd: params.cwd },
          { sessionId: "past", cwd: params.cwd, title: "Orchard archive" },
          { sessionId: "other", cwd: "D:/Elsewhere" },
        ],
      },
    });
  }
  if (method === "session/load") {
    require("node:assert/strict").equal(params.sessionId, "past");
    current = params.sessionId;
    turns = 40;
    send({
      method: "session/update",
      params: {
        sessionId: current,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "Archive replay" },
        },
      },
    });
    send({ id, result: { configOptions: config("deep") } });
  }
  if (method === "session/new") {
    require("node:assert/strict").equal(params.cwd, process.cwd());
    send({
      id,
      result: { sessionId: current, configOptions: config("quick") },
    });
    setTimeout(
      () =>
        send({
          method: "session/update",
          params: {
            sessionId: current,
            update: {
              sessionUpdate: "available_commands_update",
              availableCommands: [
                { name: "usage", description: "Inspect usage" },
              ],
            },
          },
        }),
      25,
    );
  }
  if (method === "session/set_config_option") {
    require("node:assert/strict").equal(params.configId, "model");
    send({ id, result: { configOptions: config(params.value) } });
  }
  if (method === "session/cancel")
    send({ id: pending, result: { stopReason: "cancelled" } });
  if (method === "session/prompt") {
    require("node:assert/strict").equal(params.sessionId, current);
    turns++;
    const text = params.prompt.at(-1).text;
    const assert = require("node:assert/strict");
    if (text === "take over" || text === "return switch") {
      assert.equal(params.prompt.length, 2);
      const context = params.prompt[0].text;
      assert.match(context, /Earlier dialogue/);
      if (text === "take over") {
        assert.match(context, /agent again/);
        assert.doesNotMatch(
          context,
          /source view|destination view|private task|failed lookup|Orchard/,
        );
      } else {
        assert.match(context, /only once/);
        assert.match(context, /take over/);
        assert.doesNotMatch(context, /agent again|first|failed lookup/);
      }
    } else if (text === "source view" || text === "destination view") {
      assert.equal(params.prompt.length, 3);
      assert.equal(params.prompt[1].mimeType, "image/jpeg");
      assert.ok(params.prompt[1].data.startsWith("/9j/"));
      assert.match(params.prompt[0].text, /Orchard/);
      if (text === "destination view") {
        assert.match(params.prompt[0].text, /14 rows/i);
        assert.match(params.prompt[0].text, /42 trees/i);
      }
    } else if (text === "text only" || text === "Open Notepad") {
      assert.equal(params.prompt.length, 2);
      assert.match(params.prompt[0].text, /Orchard/);
      assert.ok(params.prompt.every((p) => p.type === "text"));
    } else assert.equal(params.prompt.length, 1);
    if (text === "failed lookup")
      send({
        method: "session/update",
        params: {
          sessionId: current,
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "check",
            status: "failed",
          },
        },
      });
    if (text === "background") {
      const n = turns;
      setTimeout(() => answer(id, n + " · background"), 3500);
      return;
    }
    if (text === "wait") {
      pending = id;
      send({
        method: "session/update",
        params: {
          sessionId: current,
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Waiting for interrupt" },
          },
        },
      });
      return;
    }
    if (text === "permission") {
      pending = id;
      send({
        id: "tool",
        method: "session/request_permission",
        params: {
          sessionId: current,
          toolCall: { toolCallId: "file", title: "Test file read" },
          options: [
            { optionId: "yes", kind: "allow_once", name: "Allow once" },
          ],
        },
      });
    } else answer(id, turns + " · " + text);
  }
  if (id === "tool")
    answer(
      pending,
      result.outcome.optionId === "yes" ? "allowed" : "cancelled",
    );
});
