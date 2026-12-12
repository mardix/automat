import { AutomatMark } from "@/components/ui/AutomatMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useAuthStore } from "@/stores/authStore";
import { Link, NavLink, useMatch } from "react-router-dom";

const destinations = [
  { to: "/", label: "Flows" },
  { to: "/datastore", label: "Datastore" },
  { to: "/vault", label: "Vault" },
];

export function ConsoleNav() {
  const user = useAuthStore((state) => state.user);
  const editingFlow = useMatch("/flow/:id");
  return (
    <header className="shrink-0 border-b border-ui-divider bg-ui-panel">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-8">
        <Link to="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-ui-strong">
          <AutomatMark /> Automat
        </Link>
        <nav aria-label="Console" className="order-last flex w-full items-center gap-1 sm:order-none sm:w-auto sm:border-l sm:border-ui-line sm:pl-4">
          {destinations.map(({ to, label }) => (
            <NavLink key={to} to={to} end className={({ isActive }) =>
              `rounded-md px-3 py-2 text-sm ${isActive || (to === "/" && editingFlow)
                ? "bg-ui-surface font-semibold text-ui-strong"
                : "text-ui-muted hover:bg-ui-surface"}`
            }>{label}</NavLink>
          ))}
          <a href="/docs" className="rounded-md px-3 py-2 text-sm text-ui-muted hover:bg-ui-surface">
            Docs
          </a>
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <span title={user?.username} className="hidden max-w-36 truncate text-sm font-medium text-ui-secondary md:block">
            {user?.username}
          </span>
          <NavLink to="/account" className={({ isActive }) =>
            `whitespace-nowrap rounded-md border border-ui-line px-3 py-2 text-sm text-ui-strong ${isActive ? "bg-ui-surface" : "hover:bg-ui-surface"}`
          }>Account Settings</NavLink>
        </div>
      </div>
    </header>
  );
}
