import React from 'react';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'primary' | 'danger' | 'warning' | 'success';
  size?: 'sm' | 'md';
}

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ variant = 'primary', size = 'md', className = '', children, ...props }, ref) => {
    const baseStyles = 'inline-flex h-6 items-center rounded-pill px-2 font-semibold';

    const variantStyles = {
      primary: 'bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]',
      danger: 'bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]',
      warning: 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]',
      success: 'bg-[var(--color-success-bg)] text-[var(--color-brand-success)]',
    };

    const sizeStyles = {
      sm: 'text-caption',
      md: 'text-caption',
    };

    const finalClassName = `
      ${baseStyles}
      ${variantStyles[variant]}
      ${sizeStyles[size]}
      ${className}
    `.trim();

    return (
      <span ref={ref} className={finalClassName} {...props}>
        {children}
      </span>
    );
  }
);

Badge.displayName = 'Badge';

export default Badge;
