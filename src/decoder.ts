import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { Issue } from "./common.js";
import { decode, type Fit } from "./fit.js";

if (!isMainThread && parentPort) {
  try {
    parentPort.postMessage(decode(Buffer.from(workerData)));
  } catch {
    parentPort.postMessage(null);
  }
}
export async function decodeSafe(bytes: Buffer, signal: AbortSignal) {
  if (signal.aborted) throw new Issue("timeout");
  const worker = new Worker(new URL("./decoder.js", import.meta.url), {
    workerData: bytes,
    execArgv: [],
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 },
  });
  try {
    return await new Promise<Fit>((resolve, reject) => {
      const fail = () => reject(new Issue("invalid_fit"));
      const stop = () => reject(new Issue("timeout"));
      const timer = setTimeout(stop, 5000);
      signal.addEventListener("abort", stop, { once: true });
      worker.once("message", (result) => (result ? resolve(result) : fail()));
      worker.once("error", fail);
      worker.once("exit", () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        fail();
      });
    });
  } finally {
    await worker.terminate();
  }
}
