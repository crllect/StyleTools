export type Rgb = [ red: number, green: number, blue: number ];

export type ColorDescription = {
	oklch: { lightness: number; chroma: number; hue: number };
	hsl: { hue: number; saturation: number; lightness: number };
};

export type Contrast = { wcag: number; apca: number };
