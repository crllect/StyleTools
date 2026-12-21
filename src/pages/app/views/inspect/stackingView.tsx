import { For, Show } from "solid-js";
import type { StackingLayer, StackingReport } from "../../../../shared/toolViews";

const layerText = ( { name, zIndex }: StackingLayer ) =>
	zIndex === "auto" ? name : `${name}  (z-index ${zIndex})`;

const Row = ( props: { label: string; children: string; tone?: "good" | "bad" } ) => (
	<div class="field">
		<span class="fieldLabel">
			{ props.label }
		</span>
		<span class="fieldValue" data-tone={ props.tone }>
			{ props.children }
		</span>
	</div>
);

const toneOf = ( works: boolean | null ) => works === null ? undefined : works ? "good" : "bad";

export const StackingView = ( props: { report: StackingReport } ) => {
	const report = () => props.report;
	const ancestorContexts = () =>
		report().contexts.filter( ( context ) => context.reason !== "the page root" );
	return (
		<div class="stackingReport" aria-label="Stacking">
			<div class="fields single">
				<Row label="Element">
					{ report().name }
				</Row>
				<Row label="z-index" tone={ toneOf( report().works ) }>
					{ report().zIndex }
				</Row>
				<Show when={ report().fix }>
					<Row label="Fix">
						{ report().fix }
					</Row>
				</Show>
				<Row label="Covered by" tone={ report().coveredBy ? "bad" : undefined }>
					{ report().coveredBy
						? layerText( report().coveredBy as StackingLayer )
						: "Nothing" }
				</Row>
				<Row label="Own context">
					{ report().ownContext ?? "No" }
				</Row>
				<Row label="Trapped in">
					{ report().trappedIn
						? layerText( report().trappedIn as StackingLayer )
						: "Nothing" }
				</Row>
			</div>
			<h4 class="subTitle">
				Competes with, top first{" "}
				<span class="muted">
					{ report().competitorCount } in { report().trappedIn?.name ?? "the page" }
				</span>
			</h4>
			<table class="stackingChain" aria-label="Competitors">
				<tbody>
					<For each={ report().competitors }>
						{ ( competitor ) => (
							<tr data-self={ competitor.isSelf }>
								<td class="number">
									{ competitor.zIndex }
								</td>
								<td>
									{ competitor.name }
									{ competitor.isSelf ? "  ← this one" : "" }
								</td>
							</tr>
						) }
					</For>
				</tbody>
			</table>
			<Show when={ ancestorContexts().length > 0 }>
				<table class="stackingChain" aria-label="Stacking contexts">
					<thead>
						<tr>
							<th>
								Ancestor context
							</th>
							<th>
								z-index
							</th>
							<th>
								Because of
							</th>
						</tr>
					</thead>
					<tbody>
						<For each={ ancestorContexts() }>
							{ ( layer ) => (
								<tr>
									<td>
										{ layer.name }
									</td>
									<td class="number">
										{ layer.zIndex }
									</td>
									<td>
										{ layer.reason }
									</td>
								</tr>
							) }
						</For>
					</tbody>
				</table>
			</Show>
		</div>
	);
};
