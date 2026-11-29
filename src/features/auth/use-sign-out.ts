import { useState } from "react";
import { useNavigate } from "react-router";
import { useOptionalAppData } from "@/app/app-data-context";
import { useAuth } from "./auth-context";

/** Signs out through Better Auth, clears private caches, then leaves the app. */
export function useSignOut() {
  const { client, refresh } = useAuth();
  const appData = useOptionalAppData();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (!client || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await client.signOut();
      if (result.error) {
        setError("Couldn't sign out. Please try again.");
        return;
      }
      appData?.clearPrivateData();
      await refresh();
      navigate("/login", { replace: true, state: null });
    } catch {
      setError("Couldn't reach the service. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { signOut, busy, error };
}
