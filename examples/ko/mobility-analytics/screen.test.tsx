// @vitest-environment jsdom
import { it } from "vitest";
import { checkScreen } from "../../mobility-screen-check";

it("ko mobility-analytics handles out-of-order filter results", () => checkScreen("ko", false));
