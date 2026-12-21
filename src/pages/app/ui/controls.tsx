import type { JSX } from "solid-js";
import { For, Show, createSignal } from "solid-js";
import { WindowOutline } from "./chrome";

export const Settings = ( props: { title?: string; label?: string; children: JSX.Element } ) => (
	<section class="settings" aria-label={ props.label ?? props.title }>
		<Show when={ props.title }>
			<h3 class="settingsTitle">
				{ props.title }
			</h3>
		</Show>
		{ props.children }
		<WindowOutline strong />
	</section>
);

export const Control = ( props: { label: string; children: JSX.Element } ) => (
	<div class="control">
		<span class="controlLabel">
			{ props.label }
		</span>
		<div class="controlInput">
			{ props.children }
		</div>
	</div>
);

const moveFocus = ( event: KeyboardEvent, onPick: ( index: number ) => void, count: number ) => {
	const step = event.key === "ArrowRight" || event.key === "ArrowDown"
		? 1
		: event.key === "ArrowLeft" || event.key === "ArrowUp"
		? -1
		: 0;
	if ( step === 0 || !( event.currentTarget instanceof HTMLElement ) ) return;
	event.preventDefault();
	const buttons = [ ...event.currentTarget.querySelectorAll<HTMLButtonElement>( "button" ) ];
	const current = buttons.indexOf( document.activeElement as HTMLButtonElement );
	const next = ( Math.max( current, 0 ) + step + count ) % count;
	buttons[next]?.focus();
	onPick( next );
};

export const Segmented = <Option extends string | number>(
	props: {
		options: readonly Option[];
		value: Option | null;
		label: ( option: Option ) => string;
		onPick: ( option: Option ) => void;
		ariaLabel: string;
		title?: ( option: Option ) => string;
		onReset?: () => void;
	}
) => {
	const focusable = ( option: Option, index: number ) =>
		props.value === option || ( props.value === null && index === 0 );
	return (
		<div
			class="segmented"
			role="radiogroup"
			aria-label={ props.ariaLabel }
			onDblClick={ () => props.onReset?.() }
			onKeyDown={ ( event ) =>
				moveFocus( event, ( index ) => {
					const option = props.options[index];
					if ( option !== undefined ) props.onPick( option );
				}, props.options.length ) }
		>
			<For each={ props.options }>
				{ ( option, index ) => (
					<button
						class="segment"
						role="radio"
						aria-checked={ props.value === option }
						tabIndex={ focusable( option, index() ) ? 0 : -1 }
						title={ props.title?.( option ) }
						onClick={ () => props.onPick( option ) }
					>
						{ props.label( option ) }
					</button>
				) }
			</For>
		</div>
	);
};

export const Check = (
	props: {
		label: string;
		checked: boolean;
		disabled?: boolean;
		onChange: ( checked: boolean ) => void;
	}
) => (
	<label class="check" title={ props.label }>
		<input
			type="checkbox"
			checked={ props.checked }
			disabled={ props.disabled }
			onChange={ ( event ) => props.onChange( event.currentTarget.checked ) }
		/>
		<span class="checkLabel">
			{ props.label }
		</span>
	</label>
);

export const ConfirmButton = (
	props: { label: string; confirm: string; yes?: string; onConfirm: () => void; class?: string }
) => {
	const [ isAsking, setAsking ] = createSignal( false );
	return (
		<Show
			when={ isAsking() }
			fallback={ 
				<button
					class={ props.class ?? "miniButton" }
					onClick={ () => setAsking( true ) }
				>
					{ props.label }
				</button>
			 }
		>
			<span class="confirmRow" role="group" aria-label={ props.confirm }>
				<span class="confirmText">
					{ props.confirm }
				</span>
				<button
					class="dangerButton"
					onClick={ () => {
						setAsking( false );
						props.onConfirm();
					} }
				>
					{ props.yes ?? "Yes" }
				</button>
				<button class="textButton" onClick={ () => setAsking( false ) }>
					Cancel
				</button>
			</span>
		</Show>
	);
};
