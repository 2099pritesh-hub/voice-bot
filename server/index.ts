import { buildApp } from "./app";
import { loadConfig } from "./lib/config";

async function main() {
  const config = loadConfig();
  const app = await buildApp(config);
  await app.listen({
    port: config.port,
    host: "0.0.0.0"
  });
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
