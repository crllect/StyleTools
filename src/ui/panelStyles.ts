const panelCss = `
	.overlay {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	.shield {
		position: fixed;
		inset: 0;
		pointer-events: auto;
		cursor: crosshair;
	}

	.vision {
		position: fixed;
		inset: 0;
		pointer-events: none;
	}

	.visionFilters {
		position: fixed;
		width: 0;
		height: 0;
		overflow: hidden;
		pointer-events: none;
	}

	.panel {
		--st-bg: #1c1d21;
		--st-raised: #26282e;
		--st-sunken: #131417;
		--st-border: #3a3c44;
		--st-text: #e8e8ea;
		--st-dim: #9a9ca6;
		--st-accent: #6ea8fe;
		--st-mono: ui-monospace, SFMono-Regular, Menlo, monospace;

		position: fixed;
		width: 340px;
		pointer-events: auto;
		direction: ltr;
		font: 12px/1.4 system-ui, sans-serif;
		color: var(--st-text);
		background: var(--st-bg);
		border: 1px solid var(--st-border);
		border-radius: 8px;
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.45);
		overflow: hidden;
		user-select: none;
	}

	button {
		all: unset;
		cursor: pointer;
	}
	button:focus-visible,
	input:focus-visible,
	select:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: -2px;
	}

	.header {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 6px 6px 6px 10px;
		background: var(--st-raised);
		cursor: grab;
	}
	.header:active {
		cursor: grabbing;
	}
	.title {
		flex: 1;
		font-weight: 600;
	}
	.headerButton {
		padding: 2px 8px;
		border-radius: 4px;
		color: var(--st-dim);
	}
	.headerButton[aria-pressed="true"] {
		color: #10131a;
		background: var(--st-accent);
	}
	.close {
		width: 22px;
		height: 22px;
		border-radius: 4px;
		font-size: 16px;
		line-height: 22px;
		text-align: center;
		color: var(--st-dim);
	}
	.headerButton:hover,
	.close:hover {
		color: var(--st-text);
		background: var(--st-border);
	}

	.tabs {
		display: flex;
		background: var(--st-raised);
		border-bottom: 1px solid var(--st-border);
	}
	.tab {
		flex: 1;
		padding: 6px 0;
		text-align: center;
		color: var(--st-dim);
		border-bottom: 2px solid transparent;
	}
	.tab:hover {
		color: var(--st-text);
	}
	.tab[aria-selected="true"] {
		color: var(--st-text);
		border-bottom-color: var(--st-accent);
	}

	.body {
		min-height: 120px;
		max-height: calc(62vh - 64px);
		padding: 10px 12px;
		overflow: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--st-border) transparent;
	}

	.section {
		margin: 0 0 12px;
	}
	.section:last-child {
		margin-bottom: 0;
	}
	.sectionTitle {
		margin: 0 0 5px;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--st-dim);
	}
	.row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 5px;
	}
	.row:last-child {
		margin-bottom: 0;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.hint {
		margin: 0 0 6px;
		font-size: 11px;
		color: var(--st-dim);
	}
	.value {
		font-family: var(--st-mono);
		font-size: 11px;
		user-select: text;
		overflow-wrap: anywhere;
	}
	.dim {
		color: var(--st-dim);
	}

	.button {
		padding: 3px 8px;
		border: 1px solid var(--st-border);
		border-radius: 4px;
		background: var(--st-raised);
		white-space: nowrap;
	}
	.button:hover {
		border-color: var(--st-accent);
	}
	.button[aria-pressed="true"] {
		color: #10131a;
		background: var(--st-accent);
		border-color: var(--st-accent);
	}
	.button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.check {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		cursor: pointer;
	}
	input[type="checkbox"] {
		margin: 0;
		accent-color: var(--st-accent);
	}
	input[type="range"] {
		flex: 1;
		min-width: 0;
		margin: 0;
		accent-color: var(--st-accent);
	}
	input[type="color"] {
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1px solid var(--st-border);
		border-radius: 4px;
		background: none;
	}
	input[type="text"],
	input[type="number"],
	select,
	textarea {
		all: unset;
		box-sizing: border-box;
		min-width: 0;
		padding: 2px 6px;
		font-family: var(--st-mono);
		font-size: 11px;
		border: 1px solid var(--st-border);
		border-radius: 4px;
		background: var(--st-sunken);
		user-select: text;
	}
	input[type="number"] {
		width: 64px;
	}
	select {
		cursor: pointer;
	}
	textarea {
		display: block;
		width: 100%;
		height: 120px;
		white-space: pre;
		overflow: auto;
		cursor: text;
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.item {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 3px 5px;
		border-radius: 4px;
	}
	.item:hover,
	.item[aria-selected="true"] {
		background: var(--st-raised);
	}
	.swatch {
		flex: none;
		width: 16px;
		height: 16px;
		border: 1px solid var(--st-border);
		border-radius: 3px;
	}
	[hidden] {
		display: none !important;
	}
	.animationList {
		height: 150px;
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--st-border) transparent;
	}
	.animationRow {
		flex: none;
		cursor: pointer;
	}
	.animationRow input {
		flex: 0 0 110px;
	}
	.easing {
		flex: none;
		width: 150px;
		height: 90px;
		border-radius: 4px;
		background: var(--st-sunken);
	}
	.largeSwatch {
		width: 22px;
		height: 22px;
	}
	button.swatch:hover {
		border-color: var(--st-accent);
	}
	.sample {
		margin: 0 0 6px;
		padding: 6px 8px;
		font-size: 14px;
		border: 1px solid var(--st-border);
		border-radius: 4px;
	}
	.varRow {
		padding: 5px 0;
		border-top: 1px solid var(--st-border);
	}
	.varRow .button:first-child {
		font-family: var(--st-mono);
		font-size: 11px;
	}
	input::placeholder {
		color: var(--st-dim);
	}
	input.grow {
		flex: 1;
	}
	textarea + textarea,
	textarea + .row {
		margin-top: 6px;
	}
	.sandbox {
		position: fixed;
		width: 0;
		height: 0;
		border: 0;
		visibility: hidden;
	}
	.thumbnail {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 5px;
		box-sizing: border-box;
		color: var(--st-text);
		border: 1px solid var(--st-border);
		border-radius: 4px;
		background: #ffffff;
	}
	.thumbnail[aria-selected="true"] {
		border-color: var(--st-accent);
		box-shadow: 0 0 0 1px var(--st-accent);
	}
	.thumbnail svg {
		max-width: 100%;
		max-height: 100%;
	}
	.explanation {
		margin: 6px 0 0;
		white-space: pre-wrap;
		user-select: text;
	}
	button.item {
		text-align: left;
	}
	.inlineSwatch {
		display: inline-block;
		width: 10px;
		height: 10px;
		vertical-align: -1px;
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.toast {
		--st-bg: #1c1d21;
		--st-raised: #26282e;
		--st-border: #3a3c44;
		--st-text: #e8e8ea;
		--st-dim: #9a9ca6;
		--st-accent: #6ea8fe;

		direction: ltr;
		font: 12px/1.4 system-ui, sans-serif;
		color: var(--st-text);
	}
	.panelTools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		padding: 4px 6px;
		border-bottom: 1px solid var(--st-border);
	}
	.panelHint {
		margin: 0;
		padding: 4px 10px;
		color: var(--st-dim);
		font-size: 11px;
		border-bottom: 1px solid var(--st-border);
	}
	.toast[hidden] {
		display: none;
	}
	.toast {
		position: fixed;
		left: 50%;
		bottom: 16px;
		width: max-content;
		max-width: min(480px, calc(100vw - 16px));
		transform: translateX(-50%);
		padding: 6px 10px;
		pointer-events: none;
		background: var(--st-bg);
		border: 1px solid var(--st-border);
		border-radius: 8px;
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.35);
	}
	.panel[hidden] {
		display: none;
	}
	.stackPicker {
		--st-bg: #1c1d21;
		--st-raised: #26282e;
		--st-border: #3a3c44;
		--st-text: #e8e8ea;

		position: fixed;
		display: flex;
		flex-direction: column;
		min-width: 160px;
		max-width: 320px;
		padding: 4px 0;
		pointer-events: auto;
		font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--st-text);
		background: var(--st-bg);
		border: 1px solid var(--st-border);
		border-radius: 8px;
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.45);
	}
	.stackPicker[hidden] {
		display: none;
	}
	.stackItem {
		padding: 3px 10px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.stackItem:hover {
		background: var(--st-raised);
	}
	.loupe {
		position: fixed;
		box-sizing: content-box;
		pointer-events: none;
		background: #15161b;
		border: 1px solid #353845;
		border-radius: 12px;
		overflow: clip;
	}
	.loupeMarker {
		position: fixed;
		width: 15px;
		height: 15px;
		margin: -7.5px 0 0 -7.5px;
		pointer-events: none;
		background:
			linear-gradient(to bottom, #9fb4ff 40%, transparent 40% 60%, #9fb4ff 60%) center / 1px 100% no-repeat,
			linear-gradient(to right, #9fb4ff 40%, transparent 40% 60%, #9fb4ff 60%) center / 100% 1px no-repeat;
		filter: drop-shadow(0 0 1px #000000);
	}
	.loupeMarker[hidden],
	.loupe[hidden] {
		display: none;
	}
	.snapLegend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		margin: 4px 0;
		color: var(--st-dim);
		font-size: 11px;
	}
	.snapOptions[hidden],
	.snapLegend[hidden] {
		display: none;
	}
	.legendItem {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
`;

export const createPanelStyleSheet = () => {
	const panelStyleSheet = new CSSStyleSheet();
	panelStyleSheet.replaceSync( panelCss );
	return panelStyleSheet;
};
