export const interactivePreviewPage = "pages/interactive.html";

export type InteractivePreview = { kind: "render"; document: string; script: string };

export const isInteractivePreview = ( value: unknown ): value is InteractivePreview =>
	typeof value === "object"
	&& value !== null
	&& "kind" in value
	&& value.kind === "render"
	&& "document" in value
	&& typeof value.document === "string"
	&& "script" in value
	&& typeof value.script === "string";
