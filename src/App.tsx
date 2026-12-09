import "./styles/mobile-homepage.css";
import { AppProviders } from "./providers/AppProviders";
import { AppShell } from "./features/shell/AppShell";

export default function App() {
  return (
    <AppProviders>
      <AppShell />
    </AppProviders>
  );
}
