import type { ReactNode } from "react";
import { AppConfigProvider } from "@/entities/app-config";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import NotificationLayer from "@/shared/ui/notification/NotificationLayer";

export function BootstrapProviders({ children }: { children: ReactNode }) {
  return (
    <NotificationProvider>
      <NotificationLayer />
      <AppConfigProvider>{children}</AppConfigProvider>
    </NotificationProvider>
  );
}
