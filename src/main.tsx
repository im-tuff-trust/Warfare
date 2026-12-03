import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";

createRoot(document.getElementById("ui-root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
