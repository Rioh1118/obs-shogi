import { AlertTriangle } from "lucide-react";

export function FolderWarnings({ warnings }: { warnings: string[] }) {
  return (
    <div className="engineFolder__warnings">
      <p className="engineFolder__label">検出された問題</p>
      <ul className="engineFolder__warningList">
        {warnings.map((warning) => (
          <li key={warning} className="engineFolder__warning">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{warning}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
