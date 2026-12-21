import type { ColorScan, ColorUse, TextPair } from "../../shared/color/colorScan";

export const mergeColorScans = ( scans: ColorScan[] ): ColorScan => {
	const uses = new Map<string, ColorUse>();
	const pairs = new Map<string, TextPair>();
	for ( const { colors, pairs: scanPairs } of scans ) {
		for ( const use of colors ) {
			const known = uses.get( use.hex );
			uses.set(
				use.hex,
				known
					? {
						...known,
						text: known.text + use.text,
						background: known.background + use.background,
						border: known.border + use.border
					}
					: { ...use }
			);
		}
		for ( const pair of scanPairs ) {
			const key = `${pair.text} ${pair.background}`;
			const known = pairs.get( key );
			pairs.set(
				key,
				known ? { ...known, characters: known.characters + pair.characters } : { ...pair }
			);
		}
	}
	return {
		colors: [ ...uses.values() ],
		pairs: [ ...pairs.values() ],
		elements: scans.reduce( ( sum, scan ) => sum + scan.elements, 0 )
	};
};
