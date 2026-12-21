import { transformAsync } from "@babel/core";
import type { BunPlugin } from "bun";

const componentFiles = /\.tsx$/;

export const solidPlugin: BunPlugin = {
	name: "solid",
	setup: ( build ) => {
		build.onLoad( { filter: componentFiles }, async ( { path } ) => {
			const result = await transformAsync( await Bun.file( path ).text(), {
				filename: path,
				babelrc: false,
				configFile: false,
				presets: [
					[ "babel-preset-solid", { generate: "dom" } ],
					[ "@babel/preset-typescript", { isTSX: true, allExtensions: true } ]
				]
			} );
			return { contents: result?.code ?? "", loader: "js" };
		} );
	}
};
