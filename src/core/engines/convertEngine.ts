import type {
  Capability,
  Engine,
  EngineResult,
  Order,
} from "../capabilities/contract.mjs";
import { convertFailed, isConvertOp } from "./convertLib.ts";

// The convert engine owns the four document-format operations the contract binds to
// engine "convert": pdf-to-word, word-to-pdf, pdf-to-excel, excel-to-pdf. Step 1
// registers it and answers honestly: every op exists in the contract but none is
// implemented yet, so execute refuses with its own code instead of the generic
// "unavailable" the dispatcher answers when no engine is registered at all.
// Step 2 replaces the body of execute; the boundary rule stays as written in
// docs/convert-engine.md — every format read or write goes through convertLib.ts.

const convertEngine: Engine = {
  id: "convert",
  supports(capability: Capability): boolean {
    return capability.engine === "convert" && isConvertOp(capability.op);
  },
  async execute(input: {
    capability: Capability;
    order: Order;
    signal?: AbortSignal;
  }): Promise<EngineResult> {
    if (input.signal?.aborted)
      return convertFailed("aborted", "the convert order was aborted");
    if (!isConvertOp(input.capability.op)) {
      return convertFailed(
        "unsupported_op",
        `the convert engine does not implement ${input.capability.op ?? "this op"}`,
      );
    }
    return convertFailed(
      "not_implemented",
      `${input.capability.op} is registered but not implemented yet; it arrives in the next step`,
    );
  },
};

export default convertEngine;
