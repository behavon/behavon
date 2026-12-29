// @vitest-environment jsdom
import { it } from "vitest";
import { checkScreen } from "../../mobility-screen-check";

it("en analytics-benchmark handles unsupported engines", () => checkScreen("en", true));
