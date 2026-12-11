import { createRoot } from "react-dom/client";
import "../../devtools-ui/src/client/styles.css";
import "./styles.css";
import { DesktopApp } from "./DesktopApp.js";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(<DesktopApp />);
