import { ConsoleNav } from "@/components/layout/ConsoleNav";
import { extractErrorMessage } from "@/lib/extractError";
import { formInputClass } from "@/lib/styles";
import { useAuthStore } from "@/stores/authStore";
import { type FormEvent, useState } from "react";

export function AccountPage() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const update = useAuthStore((state) => state.updateAccount);
  const [name, setName] = useState(user?.username ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();

  const nameChanged = name.trim() !== user?.username;
  const emailChanged = email.trim() !== user?.email;
  const dirty = nameChanged || emailChanged || !!newPassword || !!confirmation;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty || !user) return;
    if (newPassword !== confirmation) {
      setFeedback({ message: "The new passwords do not match.", error: true });
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      const saved = await update({
        username: nameChanged ? name.trim() : undefined,
        email: emailChanged ? email.trim() : undefined,
        current_password: currentPassword,
        new_password: newPassword || undefined,
      });
      setName(saved.username);
      setEmail(saved.email);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setFeedback({ message: "Account settings saved." });
    } catch (error) {
      setFeedback({ message: await extractErrorMessage(error, "Could not update your account."), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ui-page">
      <ConsoleNav />
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-ui-strong">Account Settings</h1>
          <button type="button" onClick={logout} disabled={busy}
            className="rounded-md border border-ui-line px-3 py-2 text-sm text-ui-secondary hover:bg-ui-surface">
            Sign out
          </button>
        </div>
        <form onSubmit={save} className="rounded-xl border border-ui-divider bg-ui-panel">
          <fieldset disabled={busy} className="space-y-4 p-5 sm:p-6">
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Name</span>
              <input autoComplete="nickname" className={formInputClass} required
                value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Email</span>
              <input type="email" autoComplete="username" className={formInputClass} required
                value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <div className="grid gap-4 border-t border-ui-divider pt-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">New password</span>
                <input type="password" autoComplete="new-password" className={formInputClass} minLength={8} maxLength={1024}
                  value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Confirm new password</span>
                <input type="password" autoComplete="new-password" className={formInputClass} maxLength={1024} required={!!newPassword}
                  value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              </label>
            </div>
            <p className="text-xs text-ui-muted">Leave the new password fields blank to keep your current password.</p>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Current password</span>
              <input type="password" autoComplete="current-password" className={formInputClass} required
                value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
              <span className="block text-xs text-ui-muted">Required to save account changes.</span>
            </label>
            {feedback && (
              <p role={feedback.error ? "alert" : "status"}
                className={feedback.error ? "text-sm text-red-700 dark:text-red-400" : "text-sm text-emerald-700 dark:text-emerald-400"}>
                {feedback.message}
              </p>
            )}
            <button type="submit" disabled={!dirty || !currentPassword}
              className="rounded-lg bg-accent-700 px-4 py-2 text-sm font-medium text-white hover:bg-accent-800 disabled:opacity-50">
              {busy ? "Saving…" : "Save changes"}
            </button>
          </fieldset>
        </form>
      </main>
    </div>
  );
}
