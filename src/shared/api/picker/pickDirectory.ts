import { openSinglePath } from "@/shared/api/picker/openSinglePath";

export async function pickDirectory(title: string): Promise<string | null> {
  return openSinglePath({ directory: true, title });
}
