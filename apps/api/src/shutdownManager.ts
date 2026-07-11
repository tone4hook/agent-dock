import type { Server } from "node:http";
import type { TerminalManager } from "./terminalManager.js";

interface RegisterShutdownArgs {
  server: Server;
  terminals: TerminalManager;
  close(): void;
}

export function registerShutdown({ server, terminals, close }: RegisterShutdownArgs): void {
  let shuttingDown = false;

  const shutdown = (reason: string, exitCode: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`AgentDock API shutting down: ${reason}`);
    terminals.shutdown();
    let databaseClosed = false;
    const closeDatabase = () => {
      if (databaseClosed) return;
      databaseClosed = true;
      close();
    };
    server.close(() => {
      closeDatabase();
      process.exit(exitCode);
    });
    const force = setTimeout(() => {
      server.closeAllConnections();
      closeDatabase();
      process.exit(exitCode);
    }, 2000);
    force.unref();
  };

  process.once("SIGINT", () => shutdown("SIGINT", 0));
  process.once("SIGTERM", () => shutdown("SIGTERM", 0));
  process.once("SIGHUP", () => shutdown("SIGHUP", 0));
  process.once("uncaughtException", (err) => {
    console.error(err);
    shutdown("uncaughtException", 1);
  });
  process.once("unhandledRejection", (err) => {
    console.error(err);
    shutdown("unhandledRejection", 1);
  });
}
