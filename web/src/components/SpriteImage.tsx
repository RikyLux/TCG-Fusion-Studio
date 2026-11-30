import clsx from "clsx";
import { ImageOff } from "lucide-react";
import { useState } from "react";

interface SpriteImageProps {
  src: string | null | undefined;
  alt: string;
  size?: number | string;
  className?: string;
  /** Pixel art: niente interpolazione in ingrandimento. */
  pixelated?: boolean;
}

export function SpriteImage({ src, alt, size, className, pixelated = true }: SpriteImageProps) {
  // Memorizza quale src è fallito: cambiando immagine lo stato di errore si azzera da solo.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !!src && failedSrc === src;
  const style = size !== undefined ? { width: size, height: size } : undefined;
  if (!src || failed) {
    return (
      <span className={clsx("sprite sprite--missing", className)} style={style} role="img" aria-label={`${alt}: sprite non disponibile`}>
        <ImageOff size={18} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className={clsx("sprite", pixelated && "sprite--pixelated", className)}
      style={style}
      loading="lazy"
      draggable={false}
      onError={() => setFailedSrc(src)}
    />
  );
}
