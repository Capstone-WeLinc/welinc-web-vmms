import React from 'react';

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode;
  helperText?: React.ReactNode;
  error?: boolean;
  errorMessage?: React.ReactNode;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  validationType?: 'letters' | 'alphanumeric' | 'plate' | 'phone';
}

const validationRules = {
  letters: {
    pattern: "[\\p{L}\\p{M} &+.\\u2019'\\-]+",
    message: 'Use letters, spaces, apostrophes, periods, plus signs, or hyphens.',
    inputMode: 'text' as const,
  },
  alphanumeric: {
    pattern: "[\\p{L}\\p{M}\\p{N} #,/.:_()&+\\u2019'\\-]+",
    message: 'Use letters and numbers; common spaces and identifier separators are allowed.',
    inputMode: 'text' as const,
  },
  plate: {
    pattern: "[\\p{L}\\p{M}\\p{N} #,/._-]+",
    message: 'Use letters and numbers with spaces or common plate separators.',
    inputMode: 'text' as const,
  },
  phone: {
    pattern: "\\+?[0-9() .-]+",
    message: 'Use digits and common phone separators; an international number may start with +.',
    inputMode: 'tel' as const,
  },
} as const;

const FormInput = React.forwardRef<HTMLInputElement, FormInputProps>(
  (
    {
      label,
      helperText,
      error = false,
      errorMessage,
      icon,
      iconPosition = 'left',
      validationType,
      pattern,
      title,
      inputMode,
      className = '',
      onChange,
      onBlur,
      onInvalid,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      ...props
    },
    ref
  ) => {
    const [requiredError, setRequiredError] = React.useState<string | null>(null);
    const displayError = error || Boolean(requiredError);
    const displayErrorMessage = errorMessage ?? requiredError;
    const baseInputStyles = 'w-full px-4 py-3 rounded-xl bg-[var(--color-input-bg)] border border-[var(--color-input-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] transition-colors focus:outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20';

    const errorStyles = displayError ? 'border-[var(--color-brand-danger)] focus:border-[var(--color-brand-danger)] focus:ring-[var(--color-brand-danger)]/20' : '';

    const inputWrapperStyles = icon ? 'relative flex items-center' : '';

    const inputPaddingAdjustment = icon ? (iconPosition === 'left' ? 'pl-12' : 'pr-12') : '';

    return (
      <div className="flex flex-col gap-2">
        {label && (
          <label htmlFor={props.id} className="text-body font-semibold text-[var(--color-text-primary)]">
            {label}
            {props.required ? (
              <span className="ml-1 text-[var(--color-brand-danger)]">*</span>
            ) : (
              <span className="ml-1 font-normal text-[var(--color-text-secondary)]">(Optional)</span>
            )}
          </label>
        )}

        <div className={inputWrapperStyles}>
          {icon && iconPosition === 'left' && (
            <div className="absolute left-3 text-[var(--color-text-secondary)] pointer-events-none flex items-center">
              {icon}
            </div>
          )}
          <input
            ref={ref}
            className={`
              ${baseInputStyles}
              ${errorStyles}
              ${inputPaddingAdjustment}
              ${className}
            `.trim()}
            aria-invalid={displayError || ariaInvalid || undefined}
            aria-describedby={[
              ariaDescribedBy,
              displayErrorMessage ? `${props.id}-error` : undefined,
            ].filter(Boolean).join(' ') || undefined}
            pattern={validationType ? validationRules[validationType].pattern : pattern}
            title={validationType ? validationRules[validationType].message : title}
            inputMode={validationType ? validationRules[validationType].inputMode : inputMode}
            onInvalid={(event) => {
              onInvalid?.(event);
              if (!props.required || !event.currentTarget.validity.valueMissing) return;
              event.preventDefault();
              const labelText = event.currentTarget.labels?.[0]?.textContent ??
                event.currentTarget.getAttribute('aria-label') ??
                (typeof label === 'string' ? label : '') ??
                props.name ??
                'This field';
              const fieldName = labelText
                .replace(/\*/g, '')
                .replace(/\(optional\)/gi, '')
                .trim() || 'This field';
              setRequiredError(`${fieldName} is required.`);
            }}
            onChange={(event) => {
              onChange?.(event);
              if (props.required && event.currentTarget.value.trim()) {
                setRequiredError(null);
              }
            }}
            onBlur={(event) => {
              onBlur?.(event);
              if (!props.required || event.currentTarget.value.trim()) return;
              const labelText = event.currentTarget.labels?.[0]?.textContent ??
                event.currentTarget.getAttribute('aria-label') ??
                (typeof label === 'string' ? label : '') ??
                props.name ??
                'This field';
              const fieldName = labelText
                .replace(/\*/g, '')
                .replace(/\(optional\)/gi, '')
                .trim() || 'This field';
              setRequiredError(`${fieldName} is required.`);
            }}
            {...props}
          />
          {icon && iconPosition === 'right' && (
            <div className="absolute right-3 text-[var(--color-text-secondary)] pointer-events-none flex items-center">
              {icon}
            </div>
          )}
        </div>

        {displayError && displayErrorMessage && (
          <p id={`${props.id}-error`} className="text-caption text-[var(--color-brand-danger)] font-medium">
            {displayErrorMessage}
          </p>
        )}

        {!displayError && helperText && (
          <p className="text-caption text-[var(--color-text-secondary)]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

FormInput.displayName = 'FormInput';

export default FormInput;
