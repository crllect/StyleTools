export type ToolStates = Record<string, unknown>;

export type ClaimedState = { toolStates: ToolStates; persistent: boolean; shown: boolean };

export const handoffKey = "styleToolsHandoff";

export const isRecord = ( value: unknown ): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray( value );

export const restoredFrom = <State extends object>( saved: unknown, defaults: State ): State =>
	isRecord( saved ) ? { ...defaults, ...saved } : defaults;
