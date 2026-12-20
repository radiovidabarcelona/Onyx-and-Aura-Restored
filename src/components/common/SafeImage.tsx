import React, { useEffect, useRef, useState } from 'react';

export interface SafeImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'onError'> {
  fallbackSrc: string;
}

/**
 * Renders an <img> that swaps to `fallbackSrc` via a native DOM error listener
 * attached through `useRef`, avoiding inline JSX event handlers on non-interactive
 * media elements.
 */
export const SafeImage: React.FC<SafeImageProps> = ({ src, fallbackSrc, alt, ...rest }) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(src);

  useEffect(() => {
    setResolvedSrc(src);
  }, [src]);

  useEffect(() => {
    const el = imgRef.current;
    if (!el) return;

    const handleError = () => {
      setResolvedSrc((prev) => (prev === fallbackSrc ? prev : fallbackSrc));
    };

    el.addEventListener('error', handleError);
    return () => {
      el.removeEventListener('error', handleError);
    };
  }, [fallbackSrc]);

  return <img ref={imgRef} src={resolvedSrc || fallbackSrc} alt={alt} {...rest} />;
};
