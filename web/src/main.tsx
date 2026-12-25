import "@fontsource-variable/figtree";
import "@fontsource-variable/geist-mono";
import "@xyflow/react/dist/base.css";
import "./styles.css";
import { ReactFlowProvider } from "@xyflow/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { restorePanelWidth } from "./components/PanelChrome";
import { startGlass } from "./glass";
import { startLook } from "./look";

restorePanelWidth();
startLook();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ReactFlowProvider>
      <App />
    </ReactFlowProvider>
  </StrictMode>,
);

startGlass();
