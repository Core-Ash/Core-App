import { LoaderCircle, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSignOut } from "./use-sign-out";

export function LogoutButton() {
  const { signOut, busy, error } = useSignOut();

  return (
    <div>
      <Button
        variant="ghost"
        className="w-full justify-start"
        disabled={busy}
        onClick={() => {
          void signOut();
        }}
      >
        {busy ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : (
          <LogOut aria-hidden="true" />
        )}
        {busy ? "Signing out…" : "Sign out"}
      </Button>
      {error && (
        <p
          role="alert"
          className="px-3 pt-2 text-xs leading-relaxed text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
