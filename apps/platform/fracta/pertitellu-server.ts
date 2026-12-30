// Temporary compatibility launcher for the installed protected ExecStart (#93, #399).
// JavaScript only; remove when the broker and unit use civic-platform-server.mjs.
import { startCivicPlatformServer } from "./civic-platform-server.mjs";
if (import.meta.main) await startCivicPlatformServer();
