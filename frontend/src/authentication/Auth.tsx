import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Button, ErrorBox, Spinner } from "../components/ui";
import { ApiError, api, setCsrf, whenSignedOut } from "../lib/api";
import type { Me, Permission } from "../lib/types";

interface Auth { me: Me; can: (permission: Permission) => boolean; signOut: () => Promise<void> }
const Context = createContext<Auth | null>(null);
export const useAuth = () => { const auth = useContext(Context); if (!auth) throw new Error("useAuth outside of Protected"); return auth; };

/** Only decides what to show. Every request is checked again by the server, and by the bot. */
export function Protected({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "in" | "out" | "error">("loading");
  const [problem, setProblem] = useState("");
  const client = useQueryClient();
  const location = useLocation();

  const load = useCallback(async () => {
    try {
      const user = await api<Me>("/api/auth/me");
      setCsrf(user.csrf_token); setMe(user); setState("in");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState("out");
      else { setProblem(error instanceof Error ? error.message : ""); setState((s) => s === "in" ? s : "error"); }
    }
  }, []);

  useEffect(() => {
    void load();
    whenSignedOut(() => { setCsrf(""); client.clear(); setState("out"); });
    window.addEventListener("redguard:auth", load);
    return () => { whenSignedOut(() => {}); window.removeEventListener("redguard:auth", load); };
  }, [load, client]);

  const value = useMemo<Auth | null>(() => me && {
    me,
    can: (p) => me.is_owner || me.permissions.includes(p),
    signOut: async () => { await api("/api/auth/logout", { method: "POST" }); setCsrf(""); client.clear(); setState("out"); },
  }, [me, client]);

  if (state === "out") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (state === "error") return <div className="mx-auto grid min-h-dvh max-w-md place-content-center gap-4 p-6"><ErrorBox text={problem} /><Button onClick={load}>Try again</Button></div>;
  if (state === "loading" || !value) return <div className="grid min-h-dvh place-items-center"><Spinner label="Checking your session" /></div>;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
