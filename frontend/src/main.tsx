import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Protected } from "./authentication/Auth";
import { Spinner, ToastProvider } from "./components/ui";
import "./index.css";
import { ApiError } from "./lib/api";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Privacy from "./pages/Privacy";
import { SiteProvider } from "./lib/site";
import NotFound from "./pages/NotFound";

const Dashboard = lazy(() => import("./dashboard/Dashboard"));
const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <SiteProvider><ToastProvider>
          <BrowserRouter>
            <Suspense fallback={<div className="grid min-h-dvh place-items-center"><Spinner /></div>}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/boo" element={<Login />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/admin/*" element={<Protected><Dashboard /></Protected>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider></SiteProvider>
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
