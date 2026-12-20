// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Interactive 3D orientation cube for the fin preview (bottom-left of the 3D pane).
 * Clicking any face, edge, or corner snaps the camera cleanly to that direction;
 * clicking TOP sights straight down from above with the nose up (replacing "View from above").
 */
import type { FinHand } from '@openshaper/kernel';
import type { ThreeEvent } from '@react-three/fiber';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { CanvasTexture, SRGBColorSpace, Vector3 } from 'three';

type ViewcubeClick = (event: ThreeEvent<PointerEvent>) => null;

export interface FinViewcubeProps {
  onClick: ViewcubeClick;
  hand?: FinHand | null;
  scale?: number;
  color?: string;
  hoverColor?: string;
  textColor?: string;
  strokeColor?: string;
  font?: string;
}

export const finViewcubeFaces = (hand: FinHand | null | undefined) => {
  const posY = hand === 'left' ? 'OUT' : hand === 'right' ? 'IN' : 'LEFT';
  const negY = hand === 'left' ? 'IN' : hand === 'right' ? 'OUT' : 'RIGHT';
  return [
    { text: 'FRONT', rotation: -Math.PI / 2 },
    { text: 'BACK', rotation: Math.PI / 2 },
    { text: posY, rotation: Math.PI },
    { text: negY, rotation: 0 },
    { text: 'TOP', rotation: Math.PI / 2 },
    { text: 'BASE', rotation: -Math.PI / 2 },
  ] as const;
};

const makePosition = (position: [number, number, number]) =>
  new Vector3(...position).multiplyScalar(0.38);

const CORNERS = [
  [1, 1, 1],
  [1, 1, -1],
  [1, -1, 1],
  [1, -1, -1],
  [-1, 1, 1],
  [-1, 1, -1],
  [-1, -1, 1],
  [-1, -1, -1],
].map((position) => makePosition(position as [number, number, number]));

const EDGES = [
  [1, 1, 0],
  [1, 0, 1],
  [1, 0, -1],
  [1, -1, 0],
  [0, 1, 1],
  [0, 1, -1],
  [0, -1, 1],
  [0, -1, -1],
  [-1, 1, 0],
  [-1, 0, 1],
  [-1, 0, -1],
  [-1, -1, 0],
].map((position) => makePosition(position as [number, number, number]));

const EDGE_DIMENSIONS = EDGES.map(
  (edge) => edge.toArray().map((axis) => (axis === 0 ? 0.5 : 0.25)) as [number, number, number],
);

/** Camera up vector for a snapped fin view direction: nose (+X) up when viewing TOP/BASE, else +Z. */
export const upForFinViewDirection = (direction: Vector3): [number, number, number] =>
  Math.abs(direction.z) > 0.99 ? [1, 0, 0] : [0, 0, 1];

function ViewcubeHitArea({
  position,
  dimensions,
  hoverColor,
  onClick,
}: {
  position: Vector3;
  dimensions: [number, number, number];
  hoverColor: string;
  onClick: ViewcubeClick;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <mesh
      scale={1.01}
      position={position}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={(event) => {
        event.stopPropagation();
        setHovered(false);
      }}
      onPointerDown={onClick}
    >
      <boxGeometry args={dimensions} />
      <meshBasicMaterial
        color={hoverColor}
        transparent
        opacity={0.65}
        visible={hovered}
        toneMapped={false}
      />
    </mesh>
  );
}

export function FinViewcube({
  onClick,
  hand = null,
  scale = 60,
  color = '#0F172A',
  hoverColor = '#1E293B',
  textColor = '#22D3EE',
  strokeColor = '#22D3EE',
  font = '600 44px Inter, Arial, sans-serif',
}: FinViewcubeProps) {
  const { gl, invalidate } = useThree();
  const [hoveredFace, setHoveredFace] = useState<number | null>(null);
  const faces = useMemo(() => finViewcubeFaces(hand), [hand]);
  const textureSets = useMemo(
    () =>
      faces.map(({ text, rotation }) => {
        const makeTexture = (background: string) => {
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 256;
          const context = canvas.getContext('2d');
          if (context) {
            context.fillStyle = background;
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.strokeStyle = strokeColor;
            context.lineWidth = 6;
            context.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
            context.translate(canvas.width / 2, canvas.height / 2);
            context.rotate(rotation);
            context.fillStyle = textColor;
            context.font = font;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(text, 0, 0);
          }
          const texture = new CanvasTexture(canvas);
          texture.colorSpace = SRGBColorSpace;
          texture.anisotropy = gl.capabilities.getMaxAnisotropy() || 1;
          return texture;
        };
        return { normal: makeTexture(color), highlighted: makeTexture(hoverColor) };
      }),
    [color, faces, font, gl, hoverColor, strokeColor, textColor],
  );

  useEffect(() => {
    invalidate();
    return () =>
      textureSets.forEach(({ normal, highlighted }) => {
        normal.dispose();
        highlighted.dispose();
      });
  }, [textureSets, invalidate]);

  return (
    <group scale={[scale, scale, scale]}>
      <mesh
        onPointerOut={(event) => {
          event.stopPropagation();
          setHoveredFace(null);
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
          setHoveredFace(Math.floor((event.faceIndex ?? 0) / 2));
        }}
        onPointerDown={onClick}
      >
        <boxGeometry />
        {textureSets.map(({ normal, highlighted }, index) => (
          // Key by stable BoxGeometry face index (0..5), NOT face label: when hand switches
          // left <-> right, +Y and -Y swap OUT/IN labels while keeping opposite UV rotations
          // (Math.PI vs 0), so keying by label would leave swapped materials on the wrong
          // faces and render IN/OUT upside down.
          <meshBasicMaterial
            key={index}
            attach={`material-${index}`}
            map={hoveredFace === index ? highlighted : normal}
            toneMapped={false}
          />
        ))}
      </mesh>
      {EDGES.map((position, index) => (
        <ViewcubeHitArea
          key={`edge-${index}`}
          position={position}
          dimensions={EDGE_DIMENSIONS[index]!}
          hoverColor={hoverColor}
          onClick={onClick}
        />
      ))}
      {CORNERS.map((position, index) => (
        <ViewcubeHitArea
          key={`corner-${index}`}
          position={position}
          dimensions={[0.25, 0.25, 0.25]}
          hoverColor={hoverColor}
          onClick={onClick}
        />
      ))}
    </group>
  );
}
