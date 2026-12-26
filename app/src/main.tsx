import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Catch from "./components/Catch";
import "./fonts.css";
import "./theme.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Catch>
      <App />
    </Catch>
  </React.StrictMode>,
);
