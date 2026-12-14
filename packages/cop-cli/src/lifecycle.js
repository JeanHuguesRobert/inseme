// Process observation is separate from the COP control request.
export function observeChildExit(child, timeoutMs = 3000) {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new RangeError("invalid timeoutMs");
  if (!child || typeof child.once !== "function") return Promise.resolve({ state: "unobservable" });
  if (child.exitCode != null || child.signalCode != null) {
    return Promise.resolve({ state: "exited", code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    let timer;
    function finish(result) {
      clearTimeout(timer);
      child.removeListener("exit", onExit);
      child.removeListener("error", onError);
      resolve(result);
    }
    function onExit(code, signal) {
      finish({ state: "exited", code, signal });
    }
    function onError(error) {
      finish({ state: "observation_error", error: error.message });
    }
    child.once("exit", onExit);
    child.once("error", onError);
    timer = setTimeout(() => finish({ state: "timeout" }), timeoutMs);
  });
}
