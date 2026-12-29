import test from "node:test";
import assert from "node:assert/strict";
import { fetchCivicPortfolio } from "../src/components/user/civicPortfolio.js";

const url = "/api/feed/activity/fixture";
const fixture = { version: "https://jsonfeed.org/version/1.1", items: [{ id: "receipt-1" }] };
const read = (body) => fetchCivicPortfolio(url, { fetcher: async () => Response.json(body) });

test("observed zero and a contribution count are not confused with unknown counters", async () => {
  const { feed, stats } = await read({ ...fixture, _stats: { posts: 1, votes: 0 } });
  assert.deepEqual(stats, { posts: 1, propositions: null, votes: 0 });
  assert.deepEqual(feed.items, fixture.items);
  assert.deepEqual((await read(fixture)).stats, { posts: null, propositions: null, votes: null });
});

test("invalid counters stay unknown; non-feed responses are not an empty portfolio", async () => {
  assert.deepEqual(
    (await read({ ...fixture, _stats: { posts: -1, propositions: "0", votes: 1.5 } })).stats,
    { posts: null, propositions: null, votes: null }
  );
  await assert.rejects(read({ items: [] }), /indisponible/);
  await assert.rejects(read({ ...fixture, items: null }), /indisponible/);
});

test("access errors remain errors and cancellation is passed to the actual request", async () => {
  for (const [status, pattern] of [
    [403, /privé/],
    [404, /indisponible/],
    [503, /Erreur/],
  ]) {
    await assert.rejects(
      fetchCivicPortfolio(url, { fetcher: async () => new Response(null, { status }) }),
      pattern
    );
  }
  const controller = new AbortController();
  await fetchCivicPortfolio(url, {
    signal: controller.signal,
    fetcher: async (target, options) => {
      assert.equal(target, url);
      assert.equal(options.signal, controller.signal);
      return Response.json(fixture);
    },
  });
});

test("situated feed uses the human token only on the private same-origin endpoint", async () => {
  const token = "fixture-token";
  const instanceId = "fixture-instance";
  const body = {
    version: "https://jsonfeed.org/version/1.1",
    items: [],
    _stats: { wiki_revisions: 1 },
    _meta: { instance_id: instanceId },
  };
  const fetcher = async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer " + token);
    return Response.json(body);
  };
  const result = await fetchCivicPortfolio("/api/civic/portfolio", {
    accessToken: token,
    instanceId,
    fetcher,
  });
  assert.equal(result.stats.wikiRevisions, 1);
  assert.equal(result.stats.posts, null);
  await assert.rejects(
    fetchCivicPortfolio("/api/civic/portfolio", {
      accessToken: token,
      instanceId: "other",
      fetcher,
    }),
    /incohérent/
  );
  await fetchCivicPortfolio("https://other.invalid/feed", {
    accessToken: token,
    fetcher: async (_url, options) => {
      assert.equal(options.headers, undefined);
      return Response.json(body);
    },
  });
});
