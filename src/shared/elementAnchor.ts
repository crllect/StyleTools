import { isRecord } from "./persistenceProtocol";
import { isFiniteNumber, isShortText, isTextList } from "./validate";

export type ElementAnchor = {
	hosts: string;
	selector: string;
	tag: string;
	id: string;
	classes: string[];
	text: string;
	index: number;
	path: string[];
};

export type AnchorFeatures = Omit<ElementAnchor, "hosts" | "selector">;

export const anchorTextLength = 40;
export const anchorPathLength = 5;
const maxClasses = 64;

const weights = { id: 5, classPerShared: 2, text: 6, pathPerStep: 1, index: 1, selector: 1 };

export const isElementAnchor = ( value: unknown ): value is ElementAnchor =>
	isRecord( value )
	&& isShortText( value.hosts )
	&& isShortText( value.selector )
	&& isShortText( value.tag )
	&& value.tag !== ""
	&& isShortText( value.id )
	&& isTextList( value.classes, maxClasses )
	&& isShortText( value.text )
	&& isFiniteNumber( value.index )
	&& isTextList( value.path, anchorPathLength );

export const normalizedText = ( text: string ) =>
	text.replace( /\s+/g, " " ).trim().slice( 0, anchorTextLength );

export const perfectAnchorScore = ( anchor: ElementAnchor ) =>
	( anchor.id ? weights.id : 0 )
	+ anchor.classes.length * weights.classPerShared
	+ ( anchor.text ? weights.text : 0 )
	+ anchor.path.length * weights.pathPerStep
	+ weights.index
	+ weights.selector;

export const anchorScore = (
	anchor: ElementAnchor,
	candidate: AnchorFeatures,
	matchesSelector: boolean
) => {
	if ( candidate.tag !== anchor.tag ) return 0;
	const sharedClasses = anchor.classes.filter( ( name ) => candidate.classes.includes( name ) );
	const sharedPath = anchor.path.filter( ( step, index ) => candidate.path[index] === step );
	return ( anchor.id && candidate.id === anchor.id ? weights.id : 0 )
		+ sharedClasses.length * weights.classPerShared
		+ ( anchor.text && candidate.text === anchor.text ? weights.text : 0 )
		+ sharedPath.length * weights.pathPerStep
		+ ( candidate.index === anchor.index ? weights.index : 0 )
		+ ( matchesSelector ? weights.selector : 0 );
};

export const bestAnchorMatch = <Item>(
	anchor: ElementAnchor,
	candidates: { item: Item; features: AnchorFeatures; matchesSelector: boolean }[]
): Item | null => {
	const scored = candidates.map( ( { item, features, matchesSelector } ) => ( {
		item,
		score: anchorScore( anchor, features, matchesSelector )
	} ) );
	const best = Math.max( 0, ...scored.map( ( { score } ) => score ) );
	const atBest = scored.filter( ( { score } ) => score === best );
	const [ winner ] = atBest;
	return winner && atBest.length === 1 && best > perfectAnchorScore( anchor ) / 2
		? winner.item
		: null;
};
