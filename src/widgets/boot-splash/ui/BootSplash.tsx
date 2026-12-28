import "@/widgets/boot-splash/ui/BootSplash.scss";

function BootSplash() {
  return (
    <div className="loading loading__container" role="status" aria-live="polite">
      <div className="loading__content">
        <img className="loading__icon" src="/icon.svg" alt="ObsShogi" width={88} height={102} />

        <p className="loading__text">
          <span>Loading</span>
          <span className="loading__dots" aria-hidden="true">
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </span>
        </p>

        <span className="loading__srOnly">Loading</span>
      </div>
    </div>
  );
}

export default BootSplash;
