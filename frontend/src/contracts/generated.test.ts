import { compile } from "json-schema-to-typescript";
import { expect, test } from "vitest";
import schema from "../../../contracts/schema.json?raw";
import generated from "./generated.ts?raw";

test("generated.ts is current (otherwise run: npm run contracts:generate)", async () => {
  const expected = await compile(JSON.parse(schema), "BriefReadyContracts");
  expect(generated.replaceAll("\r\n", "\n")).toBe(expected);
});
