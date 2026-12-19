"use client";

import Image, { type ImageProps } from "next/image";
import { useEffect, useState } from "react";

type Props = Omit<ImageProps, "src" | "onLoad" | "onError"> & {
  src: string | null | undefined;
  fallbackSrc: string;
};

export function ShopFallbackImage({ src, fallbackSrc, style, alt, ...imageProps }: Props) {
  const [imageSource, setImageSource] = useState(src || fallbackSrc);
  const [loaded, setLoaded] = useState(!src);

  useEffect(() => {
    setImageSource(src || fallbackSrc);
    setLoaded(!src);
  }, [fallbackSrc, src]);

  const remoteImageLoading = Boolean(src) && imageSource === src && !loaded;
  return <Image
    {...imageProps}
    alt={alt}
    src={imageSource}
    style={{
      ...style,
      backgroundColor: "#eaf8f6",
      ...(remoteImageLoading ? {
        backgroundImage: `url("${fallbackSrc}")`,
        backgroundPosition: "center",
        backgroundSize: "cover",
        opacity: 0,
      } : {}),
    }}
    onLoad={() => setLoaded(true)}
    onError={() => {
      if (imageSource !== fallbackSrc) {
        setImageSource(fallbackSrc);
        setLoaded(false);
      }
    }}
  />;
}
