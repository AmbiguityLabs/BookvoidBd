import React, { useId } from 'react';

interface SwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const Switch: React.FC<SwitchProps> = ({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}) => {
  const switchId = useId();

  return (
    <div
      className={`flex items-center justify-between min-h-[48px] py-2 gap-4 select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      }`}
    >
      <label
        htmlFor={switchId}
        className={`flex flex-col flex-1 min-w-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className="text-sm font-medium text-[var(--ink)]">
          {label}
        </span>
        {description && (
          <span className="text-xs text-[var(--muted)]">
            {description}
          </span>
        )}
      </label>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
          checked ? 'bg-[var(--brand)]' : 'bg-[var(--line)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
};
