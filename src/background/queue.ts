export const queuedRuns = () => {
	let queue: Promise<unknown> = Promise.resolve();
	return <Result>( task: () => Promise<Result> ) => {
		const run = queue.then( task, task );
		queue = run.catch( () => undefined );
		return run;
	};
};
