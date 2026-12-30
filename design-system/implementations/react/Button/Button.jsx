import './Button.css';

/**
 * ボタンのコンポーネントの例。使用する条件とアクセシビリティの規則は、`design_system/components/button.md` に記載している。
 *
 * @param {object} props
 * @param {'primary'|'secondary'|'danger'} [props.variant='primary']
 * @param {'button'|'submit'|'reset'} [props.type='button']
 * @param {boolean} [props.disabled]
 */
export function Button({ variant = 'primary', type = 'button', className, children, ...rest }) {
  const classes = ['lm-button', `lm-button--${variant}`, className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
