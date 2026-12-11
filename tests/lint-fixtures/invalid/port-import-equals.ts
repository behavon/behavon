// @ts-expect-error An import assignment is CommonJS loading, which an ES module cannot use.
import requiredFacade = require("behavon");
// @ts-expect-error An import assignment is CommonJS loading, which an ES module cannot use.
export import exportedFacade = require("behavon");

void requiredFacade;
