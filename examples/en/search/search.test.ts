import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createFakeSearchApi } from "./fake-search-api";
import { Search } from "./search";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("search", () => {
  it("starts idle", () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    expect(Behavon.getSnapshot(search.view)()).toEqual({
      query: "", status: "idle", results: [], error: undefined, log: [],
    });
    search.dispose();
  });

  it("shows the results of the latest query and cancels the earlier ones", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    const view = Behavon.getSnapshot(search.view);

    search.search("b");
    await settle();
    search.search("be");
    await settle();
    search.search("beh");
    await settle();
    expect(view()?.status).toBe("searching");
    expect(server.request("b").signal.aborted).toBe(true);
    expect(server.request("be").signal.aborted).toBe(true);
    expect(server.request("beh").signal.aborted).toBe(false);

    server.request("beh").respond(["behavon", "behavior"]);
    await settle();
    expect(view()).toMatchObject({ query: "beh", status: "done", results: ["behavon", "behavior"] });
    expect(view()?.log).toEqual([
      "Started: b",
      "Cancelled: b",
      "Started: be",
      "Cancelled: be",
      "Started: beh",
      "Done: beh (2 results)",
    ]);
    search.dispose();
  });

  it("keeps the previous results on screen while the next search runs", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    const view = Behavon.getSnapshot(search.view);
    search.search("a");
    await settle();
    server.request("a").respond(["apple"]);
    await settle();
    search.search("ab");
    await settle();
    expect(view()).toMatchObject({ status: "searching", results: ["apple"] });
    search.dispose();
  });

  it("clears the screen and cancels the search when the query is emptied", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    const view = Behavon.getSnapshot(search.view);
    search.search("a");
    await settle();
    search.search("");
    await settle();
    expect(server.request("a").signal.aborted).toBe(true);
    expect(view()).toMatchObject({ query: "", status: "idle", results: [] });
    expect(view()?.log).toEqual(["Started: a", "Cancelled: a"]);
    search.dispose();
  });

  it("does not bring back cleared results in a later search", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    const view = Behavon.getSnapshot(search.view);
    search.search("a");
    await settle();
    server.request("a").respond(["apple"]);
    await settle();
    expect(view()).toMatchObject({ status: "done", results: ["apple"] });
    search.search("  ");
    await settle();
    expect(view()).toMatchObject({ status: "idle", results: [] });
    search.search("b");
    await settle();
    expect(view()).toMatchObject({ query: "b", status: "searching", results: [] });
    server.request("b").fail("boom");
    await settle();
    expect(view()).toMatchObject({ status: "failed", error: "boom", results: [] });
    search.dispose();
  });

  it("shows the error when the server fails", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    const view = Behavon.getSnapshot(search.view);
    search.search("x");
    await settle();
    server.request("x").fail("Server error");
    await settle();
    expect(view()).toMatchObject({ status: "failed", error: "Server error" });
    expect(view()?.log.at(-1)).toBe("Failed: x (Server error)");
    search.dispose();
  });

  it("aborts the running request on dispose", async () => {
    const server = createFakeSearchApi();
    const search = Behavon.createModel(Search, server.api);
    search.search("a");
    await settle();
    search.dispose();
    expect(server.request("a").signal.aborted).toBe(true);
  });
});
