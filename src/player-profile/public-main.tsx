import "../ui-system/readability.css";
import { createRoot } from "react-dom/client";
import { PlayerPublicPage } from "./public-page";
import "../access/screen.css";
import "../statistics/screen.css";
import "../ui-system/theme.css";
import "./public.css";
import "../ui-system/compact-identity.css";
createRoot(document.getElementById("root")!).render(<PlayerPublicPage />);
