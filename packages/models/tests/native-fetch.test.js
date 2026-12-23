import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import ollama from "../src/providers/ollama.js";

test("native fetch: Ollama JSON, failures and streaming bytes on loopback", async () => {
  const server = createServer(async (req, res) => {
    if (req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [] }));
    } else if (req.url === "/api/show") {
      res.end(JSON.stringify({ embedding_length: 3 }));
    } else if (req.url === "/api/embeddings") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { prompt } = JSON.parse(body);
      if (prompt === "fail") {
        res.statusCode = 503;
        res.end("unavailable");
      } else {
        res.end(JSON.stringify({ embedding: [1, 2, 3] }));
      }
    } else if (req.url === "/stream") {
      res.setHeader("Content-Type", "text/event-stream");
      res.write("data: Bonjour\n\n");
      res.end("data: [DONE]\n\n");
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  try {
    assert.equal(await ollama.checkAvailability(url), true);
    assert.deepEqual(await ollama.getModelInfo("mock", url), { embedding_length: 3 });
    assert.deepEqual(await ollama.embedMany(["one", "two"], "mock", url), [
      [1, 2, 3],
      [1, 2, 3],
    ]);
    await assert.rejects(ollama.embedOne("fail", "mock", url), /503 unavailable/);
    const response = await fetch(url + "/stream");
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of response.body) {
      assert.ok(chunk instanceof Uint8Array);
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
    assert.equal(text, "data: Bonjour\n\ndata: [DONE]\n\n");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
