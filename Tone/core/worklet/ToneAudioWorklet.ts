import { BaseContext } from "../context/BaseContext.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../context/ToneAudioNode.js";
import { noOp } from "../util/Interface.js";
import { getWorkletGlobalScope } from "./WorkletGlobalScope.js";

export interface ToneAudioWorkletOptions extends ToneAudioNodeOptions {
	workletOptions?: Partial<AudioWorkletNodeOptions>;
}
export abstract class ToneAudioWorklet<
	Options extends ToneAudioWorkletOptions,
> extends ToneAudioNode<Options> {
	readonly name: string = "ToneAudioWorklet";

	/**
	 * The processing node
	 */
	protected _worklet!: AudioWorkletNode;

	/**
	 * A dummy gain node to create a dummy audio param from
	 */
	private _dummyGain: GainNode;

	/**
	 * A dummy audio param to use when creating Params
	 */
	protected _dummyParam: AudioParam;

	/**
	 * The constructor options for the node
	 */
	protected workletOptions: Partial<AudioWorkletNodeOptions> = {};

	/**
	 * Get the name of the audio worklet
	 */
	protected abstract _audioWorkletName(): string;

	/**
	 * Invoked when the module is loaded and the node is created
	 */
	protected abstract onReady(node: AudioWorkletNode): void;

	/**
	 * Callback which is invoked when there is an error in the processing
	 */
	onprocessorerror: (e: string) => void = noOp;

	constructor(options: Options) {
		super(options);

		const name = this._audioWorkletName();

		this._dummyGain = this.context.createGain();
		this._dummyParam = this._dummyGain.gain;

		// Register the processor
		const context = this.context;
		let workletPromise = ToneAudioWorklet._workletPromises.get(context);

		if (options.workletOptions) {
			this.workletOptions = Object.assign(
				{},
				this.workletOptions,
				options.workletOptions
			);
		}

		if (workletPromise === undefined) {
			const blobUrl = URL.createObjectURL(
				new Blob([getWorkletGlobalScope()], { type: "text/javascript" })
			);
			try {
				workletPromise = context.addAudioWorkletModule(blobUrl);
			} catch (err) {
				URL.revokeObjectURL(blobUrl);
				throw err;
			}

			const currentPromise = workletPromise;
			ToneAudioWorklet._workletPromises.set(context, currentPromise);
			currentPromise.then(
				() => {
					URL.revokeObjectURL(blobUrl);
				},
				() => {
					URL.revokeObjectURL(blobUrl);
					if (
						ToneAudioWorklet._workletPromises.get(context) ===
						currentPromise
					) {
						ToneAudioWorklet._workletPromises.delete(context);
					}
				}
			);
		}

		workletPromise.then(() => {
			// create the worklet when it's ready
			if (!this.disposed) {
				this._worklet = this.context.createAudioWorkletNode(
					name,
					this.workletOptions
				);
				this._worklet.onprocessorerror = (e) =>
					this.onprocessorerror((e as ErrorEvent).message);
				this.onReady(this._worklet);
			}
		}, noOp);
	}

	private static _workletPromises = new WeakMap<BaseContext, Promise<void>>();

	dispose(): this {
		super.dispose();
		this._dummyGain.disconnect();
		this._worklet?.port.postMessage("dispose");
		this._worklet?.disconnect();
		return this;
	}
}
