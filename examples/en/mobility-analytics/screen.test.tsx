// @vitest-environment jsdom
import { it } from "vitest";
import { checkScreen } from "../../mobility-screen-check";

it("en mobility-analytics handles out-of-order filter results", () => checkScreen("en", false));
