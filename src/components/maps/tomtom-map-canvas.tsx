"use client";

import { useEffect, useRef } from "react";
import {
  createTomTomMap,
  type MapPoint,
  type TomTomMapHandle,
  type TomTomStyle,
} from "@/lib/maps/tomtom";

type Props = {
  center: MapPoint;
  zoom: number;
  style?: TomTomStyle;
  className: string;
  interactive?: boolean;
  onReady?: (map: TomTomMapHandle) => void;
  onError?: (message: string) => void;
  onMoveEnd?: (point: MapPoint) => void;
  onClick?: (point: MapPoint) => void;
};

export function TomTomMapCanvas({
  center,
  zoom,
  style = "streetLight",
  className,
  interactive = true,
  onReady,
  onError,
  onMoveEnd,
  onClick,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<TomTomMapHandle | null>(null);
  const callbackRef = useRef({ onReady, onError, onMoveEnd, onClick });
  const firstCenterRef = useRef(center);
  const firstZoomRef = useRef(zoom);
  const firstStyleRef = useRef(style);
  const firstInteractiveRef = useRef(interactive);
  const centerLat = center.lat;
  const centerLng = center.lng;

  useEffect(() => {
    callbackRef.current = { onReady, onError, onMoveEnd, onClick };
  }, [onClick, onError, onMoveEnd, onReady]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let active = true;
    let removeMoveEnd = () => {};
    let removeClick = () => {};

    void createTomTomMap(container, {
      center: firstCenterRef.current,
      zoom: firstZoomRef.current,
      style: firstStyleRef.current,
      onError: (message) => callbackRef.current.onError?.(message),
    }).then((map) => {
      if (!active) {
        map?.destroy();
        return;
      }
      if (!map) return;
      mapRef.current = map;
      map.setInteractive(firstInteractiveRef.current);
      removeMoveEnd = map.onMoveEnd((point) => callbackRef.current.onMoveEnd?.(point));
      removeClick = map.onClick((point) => callbackRef.current.onClick?.(point));
      callbackRef.current.onReady?.(map);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Could not initialize the TomTom map.", error);
      callbackRef.current.onError?.("TomTom map failed to load.");
    });

    return () => {
      active = false;
      removeMoveEnd();
      removeClick();
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const current = map.getCenter();
    if (Math.abs(current.lat - centerLat) > 0.00001 || Math.abs(current.lng - centerLng) > 0.00001) {
      map.setCenter({ lat: centerLat, lng: centerLng });
    }
  }, [centerLat, centerLng]);

  useEffect(() => {
    mapRef.current?.setStyle(style);
  }, [style]);

  useEffect(() => {
    mapRef.current?.setInteractive(interactive);
  }, [interactive]);

  return <div ref={containerRef} className={className} style={{ touchAction: "none" }} />;
}
