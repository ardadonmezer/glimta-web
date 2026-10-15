import "./styles/tokens.css";
import "./styles/fonts.css";
import "./styles/app.css";
import "./styles/print-tokens.css";
import "./styles/print.css";
import { mount } from "./ui/app";

const app = document.getElementById("app");
if (app) mount(app);
