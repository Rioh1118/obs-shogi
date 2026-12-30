import { useURLParams } from "@/shared/lib/router/useURLParams";
import CreateFileDialog from "@/features/create-file/ui/CreateFileDialog";

export default function CreateFileModal() {
  const { params, closeModal } = useURLParams();

  return (
    params.modal === "create-file" && (
      <CreateFileDialog
        initialDir={params.dir}
        initialTab={params.tab === "import" ? "import" : "board"}
        initialSfen={params.sfen}
        backTo={params.returnTo === "study-positions" ? "課題局面" : undefined}
        onBack={() => closeModal()}
        onDone={() => closeModal({ skipReturn: true })}
      />
    )
  );
}
