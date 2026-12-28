import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import net from "node:net";
import { CF_FREE_CHAT_NODE, CF_FREE_CHAT_MODEL } from "../src/cloudflare-free-chat.js";

const packageRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const pilot = pathToFileURL(join(packageRoot, "pilots/reference-js/src/main.js")).href;
const native = pathToFileURL(join(packageRoot, "src/cloudflare-free-chat.js")).href;
async function freePort() {
  const s = net.createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

test(
  "actual resident HTTP pilot uses the selected native port and a trusted per-request operation",
  { timeout: 30000 },
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), "magistral-native-http-"));
    const port = await freePort(),
      token = "fixture-service-token";
    const script = join(cwd, "pilot.mjs");
    // The host-side fixture is deliberately not configured by a visitor/map.
    // Actual native transport validation runs in the resident pilot process;
    // only provider and durable receipt production are fixture dependencies.
    await writeFile(
      script,
      `
import {boot} from ${JSON.stringify(pilot)};
import {runCloudflareFreeChat} from ${JSON.stringify(native)};
const spent=new Set();
await boot({resolveNativeOperation:async ({request,httpRequest})=>{
 const id=httpRequest.headers.get("x-fixture-admission");
 if(!["a","b","missing-receipt"].includes(id)||request.messages[0]?.content!==id)return null;
 return async input=>{
  if(spent.has(id))return {ok:false,outcome:"refused",code:"fixture_attempt_already_used"};
  spent.add(id);
  const vault={withSecret:async(ref,fn)=>fn(ref.endsWith("api_key")?"fixture-provider-token":"0123456789abcdef0123456789abcdef")};
  const result=await runCloudflareFreeChat({request:input,vault,fetchImpl:async(url,opts)=>{
   if(opts.method==="GET")return Response.json({success:true,result:url.endsWith("/tokens/verify")?{status:"active"}:url.endsWith("/subscriptions")?[]:{configured:true}});
   const req=JSON.parse(opts.body);
   if(req.messages[0].content!==id)throw Error("wrong dispatch");
   await Deno.writeTextFile("fixture-provider-posts.ndjson",JSON.stringify({id,pid:Deno.pid,model:req.model})+"\\n",{append:true});
   return Response.json({choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"fixture",type:"function",function:{name:"answer",arguments:"{}"}}]}}],usage:{neurons:1.5,prompt_tokens:22,completion_tokens:10,total_tokens:32}});
  }});
  return {...result,...(id==="missing-receipt"?{}:{receipt_ref:"cop:event:fixture-"+id})};
 };
}});
`
    );
    const child = spawn(
      "deno",
      [
        "run",
        "--no-lock",
        "--config",
        join(packageRoot, "deno.json"),
        "--allow-read",
        "--allow-write=" + cwd,
        "--allow-env",
        "--allow-net=127.0.0.1:" + port,
        script,
      ],
      {
        cwd,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          DENO_DIR: process.env.DENO_DIR || join(process.env.HOME, ".cache/deno"),
        },
        stdio: ["pipe", "pipe", "pipe"],
      }
    );
    let out = "",
      error = "";
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (error += b));
    child.on("error", (e) => (error += e.message));
    const done = once(child, "close");
    child.stdin.end(
      JSON.stringify({
        runtime: { host: "127.0.0.1", port },
        input: {
          map: [
            { ...CF_FREE_CHAT_NODE },
            { id: "paid", tier: "fallback", model: "paid", url: "https://paid.invalid" },
          ],
        },
        secrets: { MAGISTRAL_API_KEY: token },
      })
    );
    try {
      for (let i = 0; i < 100 && !out.includes("MAGISTRAL_READY"); i++) {
        if (child.exitCode !== null) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.ok(out.includes("MAGISTRAL_READY"), out + "\n" + error);
      const url = "http://127.0.0.1:" + port;
      const info = await (await fetch(url + "/service-info")).json();
      assert.equal(
        info.capabilities.find((x) => x.id === CF_FREE_CHAT_NODE.id).service_binding,
        "configured"
      );
      const submit = (id, text = id, extra = {}, auth = token) =>
        fetch(url + "/v1/chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + auth,
            "x-fixture-admission": id,
          },
          body: JSON.stringify({
            model: "cloudflare-free",
            stream: false,
            messages: [{ role: "user", content: text }],
            tools: [
              {
                type: "function",
                function: {
                  name: "answer",
                  description: "Return answer",
                  parameters: { type: "object" },
                },
              },
            ],
            tool_choice: "auto",
            max_tokens: 512,
            ...extra,
          }),
        });
      assert.equal((await submit("a", "a", {}, "wrong")).status, 401);
      assert.equal((await submit("denied")).status, 403);
      assert.equal((await submit("a", "tampered")).status, 403);
      const answers = await Promise.all([submit("a"), submit("b")]);
      for (const [i, res] of answers.entries()) {
        assert.equal(res.status, 200);
        const body = await res.json(),
          id = ["a", "b"][i];
        assert.equal(body.model, CF_FREE_CHAT_MODEL);
        assert.equal(body.usage.neurons, 1.5);
        assert.equal(body._cloudflare_receipt_ref, "cop:event:fixture-" + id);
        assert.equal(res.headers.get("X-COP-Accounting-Receipt"), body._cloudflare_receipt_ref);
      }
      assert.equal((await submit("a")).status, 403);
      assert.equal((await submit("b", "b", { stream: true })).status, 400);
      assert.equal((await submit("b", "b", { receipt_ref: "forged" })).status, 400);
      assert.equal((await submit("missing-receipt")).status, 502);
      const posts = (await readFile(join(cwd, "fixture-provider-posts.ndjson"), "utf8"))
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert.deepEqual(posts.map((x) => x.id).sort(), ["a", "b", "missing-receipt"]);
      assert.ok(posts.every((x) => x.pid === child.pid && x.model === CF_FREE_CHAT_MODEL));
      const logs = (await readFile(join(cwd, ".magistral-traffic.log"), "utf8"))
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert.equal(logs.filter((x) => x.accountingStatus === "recorded_externally").length, 2);
      assert.ok(logs.every((x) => x.nodeId === CF_FREE_CHAT_NODE.id));
    } finally {
      child.kill("SIGTERM");
      await done;
      await rm(cwd, { recursive: true, force: true });
    }
  }
);
