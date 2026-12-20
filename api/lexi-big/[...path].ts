// Vercel function: same-origin platform proxy for Lexi Big.
// Reads LEXI_BIG_ENDPOINT_URL and LEXI_BIG_BEARER_TOKEN from the server env only.

import { createNodeHandler } from "../../server/vercelNodeProxy.js";

export default createNodeHandler(process.env);
