export interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * Insignia de Roda (Grafito + Ámbar): boleta chaflanada con llave fija.
 */
export function BrandMark({ size = 34, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
    >
      <rect width="32" height="32" rx="6" fill="#1C1F24" />
      <path
        d="M 4.88,3.88 L 22.12,3.88 L 28.12,9.88 L 28.12,27.12 Q 28.12,28.12 27.12,28.12 L 4.88,28.12 Q 3.88,28.12 3.88,27.12 L 3.88,4.88 Q 3.88,3.88 4.88,3.88 Z"
        fill="#F2AE1C"
      />
      <circle cx="7.88" cy="7.88" r="1.31" fill="#1C1F24" />
      <path
        d="M 10.67,21.25 L 18.80,13.12 L 18.51,10.55 L 20.30,8.58 L 22.87,8.46 L 23.66,9.25 L 21.09,11.82 L 21.09,12.92 L 22.18,12.92 L 24.75,10.35 L 25.55,11.14 L 25.43,13.71 L 23.46,15.50 L 20.89,15.20 L 12.76,23.33 L 11.46,23.64 L 10.36,22.54 Z"
        fill="#1C1F24"
      />
    </svg>
  );
}
