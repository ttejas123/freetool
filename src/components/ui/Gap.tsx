/**
 * A gap in a sentence: an input as wide as what is written in it (the hidden copy sets the width).
 * `wrong` is the id of the message that says what is missing. Used by /contact and the footer.
 */
export const Gap = ({ label, value, wrong, ...rest }: { label: string; wrong?: string | false } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <span
    className={`inline-grid max-w-full align-baseline leading-[1.25] border-b transition-colors ${
      wrong ? 'border-rose-600' : 'border-gray-400 dark:border-white/40 focus-within:border-gray-900 dark:focus-within:border-white'
    }`}
  >
    <span aria-hidden="true" className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre pr-1">
      {value || label}
    </span>
    <input
      {...rest}
      value={value}
      size={1}
      placeholder={label}
      aria-label={label}
      aria-invalid={wrong ? true : undefined}
      aria-describedby={wrong || undefined}
      className={`col-start-1 row-start-1 w-full min-w-0 bg-transparent p-0 tracking-[inherit] leading-[inherit] outline-none text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500`}
    />
  </span>
);
