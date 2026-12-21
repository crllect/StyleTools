export type PixelShot = { image: string };

export type PixelEdges = { width: number; height: number; segments: number[] };

export const valuesPerSegment = 4;

export const segmentKinds = [ "vertical", "horizontal" ] as const;
