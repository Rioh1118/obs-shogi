import Title from "@/shared/ui/Title";
import ChooseWorkspaceButton from "@/features/choose-workspace/ui/ChooseWorkspaceButton";
import "@/pages/StartScreen.scss";

type Props = {
  message: string;
  isError?: boolean;
  onChosen: () => void;
};

export default function StartScreen({ message, isError = false, onChosen }: Props) {
  return (
    <div className="start-screen">
      <div className="start-screen__content">
        <img className="start-screen__mark" src="/icon.svg" alt="" width={594} height={691} />
        <Title />
        <p className="start-screen__message" role={isError ? "alert" : undefined}>
          {message}
        </p>
        <ChooseWorkspaceButton onChosen={onChosen} />
      </div>
    </div>
  );
}
