import { createApp } from "./app.js";
import { buildContainer } from "./buildContainer.js";
import { registerShutdown } from "./shutdownManager.js";

const port = Number(process.env.AGENT_DOCK_API_PORT ?? 8792);

const container = buildContainer();
const app = createApp(container);

const server = app.listen(port, "127.0.0.1", () => {
  console.log(`Agent*Dock API listening on http://127.0.0.1:${port}`);
});

container.terminals.attach(server);

registerShutdown({ server, terminals: container.terminals, close: container.close });
