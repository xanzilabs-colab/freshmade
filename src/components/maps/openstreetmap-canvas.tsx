"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  pointToWorld,
  visibleOsmTiles,
  worldToPoint,
  type MapPoint,
} from "@/lib/maps/openstreetmap";

type Props = {
  center: MapPoint;
  zoom: number;
  className: string;
  onMoveEnd?: (point: MapPoint) => void;
};

export function OpenStreetMapCanvas({ center, zoom, className, onMoveEnd }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    centerWorld: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [mapCenter, setMapCenter] = useState(center);
  const [mapZoom, setMapZoom] = useState(Math.max(3, Math.min(19, zoom)));
  const centerLat = center.lat;
  const centerLng = center.lng;
  const tiles = useMemo(
    () => visibleOsmTiles(mapCenter, mapZoom, size.width, size.height),
    [mapCenter, mapZoom, size.height, size.width],
  );

  useEffect(() => {
    setMapCenter((current) => current.lat === centerLat && current.lng === centerLng
      ? current
      : { lat: centerLat, lng: centerLng });
  }, [centerLat, centerLng]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const resize = () => setSize({ width: container.clientWidth, height: container.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    pointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      centerWorld: pointToWorld(mapCenter, mapZoom),
      moved: false,
    };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    const deltaX = event.clientX - pointer.startX;
    const deltaY = event.clientY - pointer.startY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 4) pointer.moved = true;
    if (!pointer.moved) return;
    setMapCenter(worldToPoint(pointer.centerWorld.x - deltaX, pointer.centerWorld.y - deltaY, mapZoom));
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    pointerRef.current = null;
    const target = event.currentTarget;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);

    let next = mapCenter;
    if (!pointer.moved) {
      const bounds = target.getBoundingClientRect();
      const centerWorld = pointToWorld(mapCenter, mapZoom);
      next = worldToPoint(
        centerWorld.x + event.clientX - bounds.left - bounds.width / 2,
        centerWorld.y + event.clientY - bounds.top - bounds.height / 2,
        mapZoom,
      );
      setMapCenter(next);
    }
    onMoveEnd?.(next);
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    setMapZoom((current) => Math.max(3, Math.min(19, current + (event.deltaY < 0 ? 1 : -1))));
  }

  return <div
    ref={containerRef}
    className={className}
    role="application"
    aria-label="Interactive OpenStreetMap pin map"
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={handlePointerUp}
    onPointerCancel={handlePointerUp}
    onWheel={handleWheel}
    style={{ position: "relative", overflow: "hidden", background: "#e5e9df", touchAction: "none", cursor: "grab" }}
  >
    {tiles.map((tile) => <Image
      key={`${mapZoom}-${tile.x}-${tile.y}`}
      src={tile.url}
      alt=""
      width={256}
      height={256}
      unoptimized
      draggable={false}
      style={{ position: "absolute", left: tile.left, top: tile.top, width: 256, height: 256, maxWidth: "none", userSelect: "none" }}
    />)}
    <span style={{ position: "absolute", right: 4, bottom: 3, padding: "2px 4px", borderRadius: 3, background: "#ffffffd9", color: "#35443a", fontSize: 10, pointerEvents: "none" }}>
      © OpenStreetMap contributors
    </span>
  </div>;
}
