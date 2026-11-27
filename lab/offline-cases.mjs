export const SAMPLE_RATE = 44100;

export const BLINK_FANIN_SHA_EXEMPT_REASON =
	"Blink HeapHashSet >=3-input parallel Float32 summation order (1-ULP non-associative across renders on unmodified v15.5.73); verified via tight RMS/peak/slice/spectrum/waveform bounds.";

const FANIN_STANDARD_TOLERANCES = {
	rmsAbs: 5e-7,
	peakAbs: 5e-6,
	sliceRmsAbs: 5e-6,
	slicePeakAbs: 1e-5,
	bandEnergyAbs: 5e-6,
	spectrum64Abs: 5e-6,
	waveformRmsAbs: 5e-6,
	waveformMaxAbs: 1e-5,
};

const FANIN_FREEVERB_TOLERANCES = {
	rmsAbs: 2e-6,
	peakAbs: 1.5e-5,
	sliceRmsAbs: 1e-5,
	slicePeakAbs: 2.5e-5,
	bandEnergyAbs: 5e-6,
	spectrum64Abs: 5e-6,
	waveformRmsAbs: 2.5e-5,
	waveformMaxAbs: 5e-5,
	stereoDiffRmsAbs: 5e-6,
};

function triggerTwoNoteSynth(Tone, destination, oscillatorType = "sawtooth") {
	const synth = new Tone.Synth({
		oscillator: { type: oscillatorType },
		envelope: {
			attack: 0.01,
			decay: 0.08,
			sustain: 0.4,
			release: 0.12,
		},
	}).connect(destination);
	synth.triggerAttackRelease("C3", 0.14, 0.05);
	synth.triggerAttackRelease("G3", 0.14, 0.24);
	return synth;
}

function triggerSustainedSaw(Tone, destination, duration = 0.45) {
	const env = new Tone.AmplitudeEnvelope({
		attack: 0.01,
		decay: 0.05,
		sustain: 0.8,
		release: 0.1,
	}).connect(destination);
	const osc = new Tone.Oscillator(220, "sawtooth").connect(env);
	osc.start(0.05).stop(0.05 + duration + 0.12);
	env.triggerAttackRelease(duration, 0.05);
	return { osc, env };
}

function triggerStaccatoBurst(Tone, destination, note = "E4") {
	const synth = new Tone.Synth({
		oscillator: { type: "sawtooth" },
		envelope: {
			attack: 0.005,
			decay: 0.04,
			sustain: 0.3,
			release: 0.05,
		},
	}).connect(destination);
	synth.triggerAttackRelease(note, 0.07, 0.05);
	return synth;
}

export const OFFLINE_CASES = [
	// --- Instruments & Sources ---
	{
		id: "inst_synth",
		category: "instrument",
		description: "Default Synth single note C4",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.Synth().toDestination();
			synth.triggerAttackRelease("C4", 0.25, 0.05);
		},
	},
	{
		id: "inst_monosynth",
		category: "instrument",
		description: "Default MonoSynth single note A3 with filter envelope",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.MonoSynth().toDestination();
			synth.triggerAttackRelease("A3", 0.25, 0.05);
		},
	},
	{
		id: "inst_fmsynth",
		category: "instrument",
		description: "Default FMSynth single note E4",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.FMSynth().toDestination();
			synth.triggerAttackRelease("E4", 0.25, 0.05);
		},
	},
	{
		id: "inst_amsynth",
		category: "instrument",
		description: "Default AMSynth single note G3",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.AMSynth().toDestination();
			synth.triggerAttackRelease("G3", 0.25, 0.05);
		},
	},
	{
		id: "inst_duosynth",
		category: "instrument",
		description: "Default DuoSynth dual-voice vibrato note D4",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.DuoSynth().toDestination();
			synth.triggerAttackRelease("D4", 0.25, 0.05);
		},
	},
	{
		id: "inst_membranesynth",
		category: "instrument",
		description: "Default MembraneSynth percussive kick C2",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const synth = new Tone.MembraneSynth().toDestination();
			synth.triggerAttackRelease("C2", 0.2, 0.05);
		},
	},
	{
		id: "inst_metalsynth",
		category: "instrument",
		description: "Default MetalSynth 6-oscillator FM metallic hit C4",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		shaCompare: false,
		shaExemptReason: BLINK_FANIN_SHA_EXEMPT_REASON,
		tolerances: FANIN_STANDARD_TOLERANCES,
		render(Tone) {
			const synth = new Tone.MetalSynth().toDestination();
			synth.triggerAttackRelease("C4", 0.2, 0.05);
		},
	},
	{
		id: "inst_polysynth_chord",
		category: "instrument",
		description: "PolySynth(Synth) 4-voice Cmaj7 chord",
		duration: 0.7,
		channels: 1,
		deterministic: true,
		shaCompare: false,
		shaExemptReason: BLINK_FANIN_SHA_EXEMPT_REASON,
		tolerances: FANIN_STANDARD_TOLERANCES,
		render(Tone) {
			const synth = new Tone.PolySynth(Tone.Synth).toDestination();
			synth.triggerAttackRelease(["C4", "E4", "G4", "B4"], 0.3, 0.05);
		},
	},
	{
		id: "src_osc_ampenv",
		category: "source",
		description: "Sawtooth Oscillator routed through AmplitudeEnvelope",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const env = new Tone.AmplitudeEnvelope({
				attack: 0.02,
				decay: 0.1,
				sustain: 0.5,
				release: 0.15,
			}).toDestination();
			const osc = new Tone.Oscillator(440, "sawtooth").connect(env);
			osc.start(0.05).stop(0.55);
			env.triggerAttackRelease(0.25, 0.05);
		},
	},
	{
		id: "inst_plucksynth",
		category: "instrument",
		description:
			"Default PluckSynth Karplus-Strong pluck (stochastic pink noise exciter)",
		duration: 0.7,
		channels: 1,
		deterministic: false,
		render(Tone) {
			const pluck = new Tone.PluckSynth().toDestination();
			pluck.triggerAttack("C4", 0.05);
			pluck.triggerRelease(0.12);
		},
	},

	// --- Effects & Components ---
	{
		id: "fx_chorus",
		category: "effect",
		description: "Default stereo Chorus with LFO modulation",
		duration: 0.7,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const chorus = new Tone.Chorus().toDestination().start(0);
			triggerTwoNoteSynth(Tone, chorus, "sawtooth");
		},
	},
	{
		id: "fx_feedbackdelay",
		category: "effect",
		description: "FeedbackDelay (0.15s, 0.5 feedback) on staccato synth",
		duration: 0.85,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const delay = new Tone.FeedbackDelay(0.15, 0.5).toDestination();
			triggerStaccatoBurst(Tone, delay, "E4");
		},
	},
	{
		id: "fx_pingpongdelay",
		category: "effect",
		description: "Stereo PingPongDelay (0.15s, 0.5 feedback) on staccato synth",
		duration: 0.85,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const delay = new Tone.PingPongDelay(0.15, 0.5).toDestination();
			triggerStaccatoBurst(Tone, delay, "E4");
		},
	},
	{
		id: "fx_distortion",
		category: "effect",
		description: "Default Distortion waveshaper on 2-note sawtooth synth",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const dist = new Tone.Distortion().toDestination();
			triggerTwoNoteSynth(Tone, dist, "sawtooth");
		},
	},
	{
		id: "fx_bitcrusher",
		category: "effect",
		description: "Default BitCrusher (AudioWorklet) on 2-note sawtooth synth",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const crusher = new Tone.BitCrusher().toDestination();
			triggerTwoNoteSynth(Tone, crusher, "sawtooth");
		},
	},
	{
		id: "fx_autofilter",
		category: "effect",
		description: "Default AutoFilter LFO filter sweep on sustained sawtooth",
		duration: 0.7,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const autoFilter = new Tone.AutoFilter().toDestination().start(0);
			triggerSustainedSaw(Tone, autoFilter, 0.45);
		},
	},
	{
		id: "fx_phaser",
		category: "effect",
		description: "Default stereo Phaser (10-stage allpass) on sustained sawtooth",
		duration: 0.7,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const phaser = new Tone.Phaser().toDestination();
			triggerSustainedSaw(Tone, phaser, 0.45);
		},
	},
	{
		id: "fx_tremolo",
		category: "effect",
		description: "Default stereo Tremolo amplitude LFO on sustained sawtooth",
		duration: 0.7,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const tremolo = new Tone.Tremolo().toDestination().start(0);
			triggerSustainedSaw(Tone, tremolo, 0.45);
		},
	},
	{
		id: "fx_chebyshev",
		category: "effect",
		description: "Chebyshev order-9 waveshaper on 2-note sine synth",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		render(Tone) {
			const cheby = new Tone.Chebyshev(9).toDestination();
			triggerTwoNoteSynth(Tone, cheby, "sine");
		},
	},
	{
		id: "fx_freeverb",
		category: "effect",
		description: "Default stereo Freeverb (AudioWorklet comb filters) on burst",
		duration: 0.9,
		channels: 2,
		deterministic: true,
		shaCompare: false,
		shaExemptReason: BLINK_FANIN_SHA_EXEMPT_REASON,
		tolerances: FANIN_FREEVERB_TOLERANCES,
		render(Tone) {
			const reverb = new Tone.Freeverb().toDestination();
			triggerStaccatoBurst(Tone, reverb, "C4");
		},
	},
	{
		id: "fx_eq3_compressor",
		category: "effect",
		description: "EQ3(-6, 3, 6) chained into default Dynamics Compressor",
		duration: 0.6,
		channels: 1,
		deterministic: true,
		shaCompare: false,
		shaExemptReason: BLINK_FANIN_SHA_EXEMPT_REASON,
		tolerances: FANIN_STANDARD_TOLERANCES,
		render(Tone) {
			const comp = new Tone.Compressor().toDestination();
			const eq = new Tone.EQ3(-6, 3, 6).connect(comp);
			triggerTwoNoteSynth(Tone, eq, "sawtooth");
		},
	},
	{
		id: "fx_stereowidener",
		category: "effect",
		description: "StereoWidener(0.85) on asymmetric L/R merged oscillators",
		duration: 0.6,
		channels: 2,
		deterministic: true,
		render(Tone) {
			const widener = new Tone.StereoWidener(0.85).toDestination();
			const merge = new Tone.Merge().connect(widener);
			const envL = new Tone.AmplitudeEnvelope({
				attack: 0.01,
				decay: 0.05,
				sustain: 0.7,
				release: 0.1,
			}).connect(merge, 0, 0);
			const envR = new Tone.AmplitudeEnvelope({
				attack: 0.01,
				decay: 0.05,
				sustain: 0.7,
				release: 0.1,
			}).connect(merge, 0, 1);
			const oscL = new Tone.Oscillator(220, "sawtooth").connect(envL);
			const oscR = new Tone.Oscillator(330, "triangle").connect(envR);
			oscL.start(0.05).stop(0.55);
			oscR.start(0.05).stop(0.55);
			envL.triggerAttackRelease(0.35, 0.05);
			envR.triggerAttackRelease(0.35, 0.05);
		},
	},

	// --- Transport & Scheduling-Driven Synthesis ---
	{
		id: "transport_part_tempo_change",
		category: "transport",
		description:
			"Transport + Part 6-note arpeggio with BPM ramp 120 -> 180",
		duration: 1.2,
		channels: 1,
		deterministic: true,
		render(Tone, context) {
			const transport = context.transport;
			transport.bpm.value = 120;
			transport.bpm.rampTo(180, 0.25, 0.25);

			const synth = new Tone.Synth({
				oscillator: { type: "triangle" },
				envelope: {
					attack: 0.005,
					decay: 0.04,
					sustain: 0.3,
					release: 0.06,
				},
			}).toDestination();

			const events = [
				["0:0:0", "C4"],
				["0:0:2", "E4"],
				["0:1:0", "G4"],
				["0:1:2", "C5"],
				["0:2:0", "B4"],
				["0:2:2", "G4"],
			];

			const part = new Tone.Part((time, note) => {
				synth.triggerAttackRelease(note, 0.08, time);
			}, events);

			part.start(0);
			transport.start(0.05);
		},
	},
];
