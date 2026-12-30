import "@/widgets/boot-splash/ui/BootSplash.scss";

function BootSplash() {
  return (
    <div className="loading loading__container" role="status" aria-live="polite">
      <div className="loading__content">
        <img className="loading__icon" src="/icon.svg" alt="ObsShogi" width={88} height={102} />
        <p className="loading__text">設定を読み込んでいます</p>
      </div>
    </div>
  );
}

export default BootSplash;
