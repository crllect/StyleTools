import type { CreateTool, Tool, ToolContext } from "../core/tool";
import type { ToolStates } from "../shared/persistenceProtocol";
import { createInspect } from "./inspect";
import { createPage } from "./page/page";
import { createRuler } from "./ruler/ruler";

export const toolNames = [ "Inspect", "Ruler", "Page" ] as const;

export type ToolName = typeof toolNames[number];

const createToolByName: Record<ToolName, CreateTool> = {
	Inspect: createInspect,
	Ruler: createRuler,
	Page: createPage
};

export const createToolRegistry = ( context: ToolContext, savedStates: ToolStates ) => {
	const createdTools = new Map<ToolName, Tool>();

	const get = ( name: ToolName ) => {
		const tool = createdTools.get( name )
			?? createToolByName[name]( context, savedStates[name] );
		createdTools.set( name, tool );
		return tool;
	};

	const collectStates = (): ToolStates =>
		Object.fromEntries(
			[ ...createdTools ].flatMap( ( [ name, tool ] ) =>
				tool.saveState ? [ [ name, tool.saveState() ] ] : []
			)
		);

	const resetAll = () => {
		for ( const tool of createdTools.values() ) tool.reset();
		context.pageStyles.removeAll();
		context.overlay.requestDraw();
	};

	toolNames.forEach( get );

	return { get, collectStates, resetAll };
};
