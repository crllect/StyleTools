import type { ColorScheme } from "./color/colorScheme";
import type { ToolToggle } from "./layer";

export const iconPaths = {
	select:
		"M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z",
	measure:
		"M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z M14.5 12.5l2-2 M11.5 9.5l2-2 M8.5 6.5l2-2 M17.5 15.5l2-2",
	eyedropper:
		"M12 9l-8.414 8.414A2 2 0 0 0 3 18.828v1.344a2 2 0 0 1-.586 1.414A2 2 0 0 1 3.828 21h1.344a2 2 0 0 0 1.414-.586L15 12 M18 9l.4.4a1 1 0 1 1-3 3l-3.8-3.8a1 1 0 1 1 3-3l.4.4 3.4-3.4a1 1 0 1 1 3 3z M2 22l.414-.414",
	grid: "M4 4h16v16H4z M9.3 4v16 M14.6 4v16",
	pause:
		"M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1z M6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1z",
	scheme:
		"M12 2v2 M14.837 16.385a6 6 0 1 1-7.223-7.222c.624-.147.97.66.715 1.248a4 4 0 0 0 5.26 5.259c.589-.255 1.396.09 1.248.715 M16 12a4 4 0 0 0-4-4 M19 5l-1.256 1.256 M20 12h2",
	timer:
		"M12 3a9.75 9.75 0 0 1 6.74 2.74 M18.74 5.74 21 8 M21 8V3 M7.5 19.794c-6-3.464-6-12.124 0-15.588 M7.5 4.206A9 9 0 0 1 12 3 M12 7v5l4 2 M14 20.775A9 9 0 0 1 12 21 M19 17.656a9 9 0 0 1-1.5 1.456 M21 12a9 9 0 0 1-.228 2 M21 8h-5",
	help: "M9.2 9.2a2.9 2.9 0 1 1 4 2.7c-.8.4-1.2 1-1.2 1.8v.8 M12 17.6v.1",
	properties: "M4 4h16v16H4z M15 4v16",
	tools: "M5 12h.01 M12 12h.01 M19 12h.01",
	capture:
		"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z M9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
	back: "M14.5 6l-6 6 6 6",
	forward: "M9.5 6l6 6-6 6",
	more: "M7 7l5 5-5 5 M13 7l5 5-5 5",
	up: "M6 14.5l6-6 6 6",
	down: "M6 9.5l6 6 6-6",
	grip: "M9 6h.01 M15 6h.01 M9 12h.01 M15 12h.01 M9 18h.01 M15 18h.01",
	library:
		"M12 5v16 M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z",
	sun: "M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41",
	moon:
		"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
};

export type IconName = keyof typeof iconPaths;

export const toolIcons: Record<ToolToggle, IconName> = {
	select: "select",
	measure: "measure",
	capture: "capture",
	pick: "eyedropper",
	timer: "timer",
	pause: "pause",
	scheme: "scheme"
};

export const schemeIconOf = ( forced: ColorScheme | null ): IconName =>
	forced === "light" ? "sun" : forced === "dark" ? "moon" : "scheme";
