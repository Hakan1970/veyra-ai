import "./ui/styles.css";
import { installLog, mountLog } from "./ui/log";
installLog();
import { mount } from "./ui/app";

mount(document.getElementById("app")!);
mountLog();
