// @vitest-environment jsdom
import { it } from "vitest";
import { checkScreen } from "../../mobility-screen-check";

it("ko analytics-benchmark handles unsupported engines", () => checkScreen("ko", true));
