import { describe, expect, it, vi } from "bun:test";
import { withEndpointFailover, withRpcRetry } from "./rpcRetry.js";

function transientError(): Error {
  return Object.assign(
    new Error("RPC: starknet_chainId -32029: Too Many Requests"),
    {
      code: -32029,
    },
  );
}

function specError(): Error {
  return new Error(
    "RPC specification version is not supported by this library",
  );
}

describe(withEndpointFailover, () => {
  it("fails over to the next endpoint", async () => {
    const seen: string[] = [];
    const result = await withEndpointFailover(["a", "b"], async (url) => {
      seen.push(url);
      if (url === "a") throw transientError();
      return "ok";
    });
    expect(result).toBe("ok");
    expect(seen).toEqual(["a", "b"]);
  });

  it("throws the last error when every endpoint fails", async () => {
    await expect(
      withEndpointFailover(["a", "b"], async () => {
        throw transientError();
      }),
    ).rejects.toThrow("Too Many Requests");
  });

  it("rethrows non-failover errors without trying further endpoints", async () => {
    let calls = 0;
    await expect(
      withEndpointFailover(["a", "b"], async () => {
        calls += 1;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });

  it("fails over on unsupported RPC spec", async () => {
    const seen: string[] = [];
    const result = await withEndpointFailover(["a", "b"], async (url) => {
      seen.push(url);
      if (url === "a") throw specError();
      return "ok";
    });
    expect(result).toBe("ok");
    expect(seen).toEqual(["a", "b"]);
  });
});

describe(withRpcRetry, () => {
  it("waits two then four seconds after transient failures", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const calls: number[] = [];
      const result = withRpcRetry(async () => {
        calls.push(Date.now());
        if (calls.length < 3) throw transientError();
        return "ok";
      });
      // Run each backoff as soon as the failed operation schedules it.
      for (let retry = 0; retry < 2; retry++) {
        await Promise.resolve();
        vi.advanceTimersToNextTimer();
        await Promise.resolve();
      }
      expect(calls).toEqual([0, 2_000, 6_000]);
      expect(await result).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rethrows non-transient errors immediately", async () => {
    let calls = 0;
    await expect(
      withRpcRetry(async () => {
        calls += 1;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });
});
