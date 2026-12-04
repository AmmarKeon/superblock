import React from "react";
import ReactDOM from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { useTheme } from "./lib/theme";
import "./styles.css";
import App from "./App";

/** Astryx's Theme sets data-theme on <html> (or removes it for System); styles.css keys its tokens off it. */
function Root() {
  const mode = useTheme();
  return (
    <Theme theme={neutralTheme} mode={mode}>
      <App />
    </Theme>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
