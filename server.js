let stage = "config";
async function start() {
  const home = import.meta.dirname.match(/^(\/home\/[^/]+)\/domains\/[^/]+\/hbuilds\//)?.[1];
  if (home) process.env.GARMIN_HOME = `${home}/.garmin-workout-mcp`;
  const { privateFile } = await import("./dist/config.js");
  stage = "auth";
  const { State } = await import("./dist/auth.js");
  stage = "app";
  const { application } = await import("./dist/app.js");
  stage = "storage";
  const db = new State(privateFile("state.sqlite"));
  stage = "listen";
  const server = application(db).listen(Number(process.env.PORT ?? 3310), "127.0.0.1");
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
}
start().catch((error) => {
  console.error("startup failed", stage, /^[A-Z_]{1,40}$/.test(error.code) ? error.code : "other");
  process.exitCode = 1;
});
