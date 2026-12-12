import type { ReactNode } from "react";
import { AppConfigProvider } from "@/entities/app-config";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import NotificationLayer from "@/shared/ui/notification/NotificationLayer";

/** 起動した時から在る provider。通知の置き場と、それを描く層と、設定を張る */
export function BootstrapProviders({ children }: { children: ReactNode }) {
  return (
    <NotificationProvider>
      <NotificationLayer />
      <AppConfigProvider>{children}</AppConfigProvider>
    </NotificationProvider>
  );
}
