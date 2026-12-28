// Explicit production composition: the native node is only executable
// through the independently admitted resident operation.
import base from "./local-codex-acp.js";
import { CF_FREE_CHAT_NODE } from "../../src/cloudflare-free-chat.js";
if (!base.length) throw Error("local-codex-acp-guide requires the existing ACP configuration");
export default [...base, { ...CF_FREE_CHAT_NODE }];
