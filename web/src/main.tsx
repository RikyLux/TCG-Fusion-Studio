import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppLayout } from "./App";
import { ToastProvider } from "./components/ui/Toast";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage";
import { ExplorerPage } from "./features/explorer/ExplorerPage";
import { ExperimentsPage } from "./features/experiments/ExperimentsPage";
import { GalleryPage } from "./features/gallery/GalleryPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { StudioPage } from "./features/studio/StudioPage";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/pages.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1 },
  },
});

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: "/", element: <ExplorerPage /> },
      { path: "/studio/:spriteId", element: <StudioPage /> },
      { path: "/gallery", element: <GalleryPage /> },
      { path: "/analytics", element: <AnalyticsPage /> },
      { path: "/experiments", element: <ExperimentsPage /> },
      { path: "/settings", element: <SettingsPage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
