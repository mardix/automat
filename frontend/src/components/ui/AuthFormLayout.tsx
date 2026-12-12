import { AutomatMark } from "@/components/ui/AutomatMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { Loader2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

interface AuthFormLayoutProps {
  /** Page heading e.g. "Sign in" or "Create account" */
  title: string;
  /** Error message to display (if any) */
  error?: string | null;
  /** Form fields and submit button */
  children: ReactNode;
  /** Submit button props */
  submitLabel: string;
  submitLoadingLabel: string;
  submitIcon: LucideIcon;
  loading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  /** Footer link */
  showFooter?: boolean;
  showDocs?: boolean;
  footerText: string;
  footerLinkText: string;
  footerLinkTo: string;
}

export function AuthFormLayout({
  title,
  error,
  children,
  submitLabel,
  submitLoadingLabel,
  submitIcon: Icon,
  loading,
  onSubmit,
  showFooter = true,
  showDocs = false,
  footerText,
  footerLinkText,
  footerLinkTo,
}: AuthFormLayoutProps) {
  return (
    <div className="relative min-h-screen bg-ui-page flex items-center justify-center py-16">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm mx-4">
        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <AutomatMark className="size-10" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ui-strong">
              Automat
            </h1>
          </div>
        </div>

        {/* Form card */}
        <div className="bg-ui-panel border border-ui-divider rounded-2xl p-6 shadow-sm sm:p-8">
          <h2 className="text-lg font-medium text-ui-text mb-6">{title}</h2>

          {error && (
            <div className="mb-4 p-3 bg-red-900/30 border border-red-800 rounded-md text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            {children}
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-600
                hover:bg-accent-700 text-white text-sm font-medium rounded-lg transition-colors
                disabled:opacity-60"
            >
              {loading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Icon size={16} />
              )}
              {loading ? submitLoadingLabel : submitLabel}
            </button>
          </form>

          {showFooter && (
            <p className="mt-4 text-center text-xs text-ui-subtle">
              {footerText}{" "}
              <Link
                to={footerLinkTo}
                className="text-accent-700 dark:text-accent-400 hover:text-accent-800 dark:hover:text-accent-300"
              >
                {footerLinkText}
              </Link>
            </p>
          )}
          {showDocs && (
            <p className="mt-4 text-center text-sm">
              <a href="/docs" className="text-ui-secondary underline underline-offset-4 hover:text-ui-strong">
                Docs
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
