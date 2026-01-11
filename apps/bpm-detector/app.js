// BPM Detector App
// Luistert 10 seconden via microfoon en berekent BPM

const LISTEN_DURATION = 10; // seconden
const SAMPLE_RATE = 44100;
const FFT_SIZE = 2048;

let audioContext;
let analyser;
let microphone;
let isListening = false;

// DOM Elements
const startBtn = document.getElementById('startBtn');
const status = document.getElementById('status');
const progressContainer = document.getElementById('progressContainer');
const progressBar = document.getElementById('progressBar');
const result = document.getElementById('result');

startBtn.addEventListener('click', startListening);

async function startListening() {
    if (isListening) return;

    try {
        // Request microphone access
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
            }
        });

        isListening = true;
        startBtn.disabled = true;
        startBtn.classList.add('listening');
        startBtn.textContent = 'LUISTEREN...';
        result.textContent = '';
        result.classList.remove('error');
        progressContainer.classList.add('visible');

        // Setup audio context
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = FFT_SIZE;
        analyser.smoothingTimeConstant = 0.5;

        microphone = audioContext.createMediaStreamSource(stream);
        microphone.connect(analyser);

        // Collect audio data for BPM analysis
        const beats = [];
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        let lastEnergy = 0;
        let lastBeatTime = 0;
        const energyHistory = [];
        const ENERGY_HISTORY_SIZE = 43; // ~1 second of history at 43 samples/sec

        const startTime = Date.now();
        const endTime = startTime + (LISTEN_DURATION * 1000);

        function analyze() {
            const now = Date.now();
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / (LISTEN_DURATION * 1000) * 100, 100);

            // Update UI
            progressBar.style.width = `${progress}%`;
            const secondsLeft = Math.ceil((LISTEN_DURATION * 1000 - elapsed) / 1000);
            status.textContent = `Luisteren... ${LISTEN_DURATION - secondsLeft}s / ${LISTEN_DURATION}s`;

            if (now >= endTime) {
                finishListening(stream, beats);
                return;
            }

            // Get frequency data
            analyser.getByteFrequencyData(dataArray);

            // Calculate energy (focus on bass frequencies for beat detection)
            // Bass frequencies are typically in bins 0-10 for kick drums
            let energy = 0;
            const bassEnd = Math.floor(200 / (SAMPLE_RATE / FFT_SIZE)); // Up to ~200Hz
            for (let i = 0; i < bassEnd; i++) {
                energy += dataArray[i] * dataArray[i];
            }
            energy = Math.sqrt(energy / bassEnd);

            // Maintain energy history for adaptive threshold
            energyHistory.push(energy);
            if (energyHistory.length > ENERGY_HISTORY_SIZE) {
                energyHistory.shift();
            }

            // Calculate average energy
            const avgEnergy = energyHistory.reduce((a, b) => a + b, 0) / energyHistory.length;

            // Beat detection: energy spike above threshold
            const threshold = avgEnergy * 1.4;
            const minBeatInterval = 200; // Minimum 200ms between beats (max 300 BPM)

            if (energy > threshold &&
                energy > lastEnergy &&
                (now - lastBeatTime) > minBeatInterval) {
                beats.push(now);
                lastBeatTime = now;
            }

            lastEnergy = energy;

            requestAnimationFrame(analyze);
        }

        analyze();

    } catch (error) {
        console.error('Error accessing microphone:', error);
        result.textContent = 'Kon geen toegang krijgen tot de microfoon. Geef toestemming en probeer opnieuw.';
        result.classList.add('error');
        resetUI();
    }
}

function finishListening(stream, beats) {
    // Stop microphone
    stream.getTracks().forEach(track => track.stop());
    if (audioContext) {
        audioContext.close();
    }

    // Calculate BPM from detected beats
    if (beats.length < 2) {
        result.textContent = 'Geen beats gedetecteerd. Probeer met luidere muziek.';
        result.classList.add('error');
    } else {
        // Calculate intervals between beats
        const intervals = [];
        for (let i = 1; i < beats.length; i++) {
            intervals.push(beats[i] - beats[i - 1]);
        }

        // Remove outliers (very short or very long intervals)
        const sortedIntervals = [...intervals].sort((a, b) => a - b);
        const q1Index = Math.floor(sortedIntervals.length * 0.25);
        const q3Index = Math.floor(sortedIntervals.length * 0.75);
        const q1 = sortedIntervals[q1Index];
        const q3 = sortedIntervals[q3Index];
        const iqr = q3 - q1;

        const filteredIntervals = intervals.filter(
            interval => interval >= (q1 - 1.5 * iqr) && interval <= (q3 + 1.5 * iqr)
        );

        if (filteredIntervals.length === 0) {
            result.textContent = 'Kon BPM niet bepalen. Probeer opnieuw.';
            result.classList.add('error');
        } else {
            // Calculate average interval
            const avgInterval = filteredIntervals.reduce((a, b) => a + b, 0) / filteredIntervals.length;

            // Convert to BPM
            let bpm = Math.round(60000 / avgInterval);

            // Normalize to reasonable BPM range (60-180)
            while (bpm < 60) bpm *= 2;
            while (bpm > 180) bpm /= 2;

            result.textContent = `${bpm} BPM`;
        }
    }

    resetUI();
}

function resetUI() {
    isListening = false;
    startBtn.disabled = false;
    startBtn.classList.remove('listening');
    startBtn.textContent = 'START';
    status.textContent = '';
    progressContainer.classList.remove('visible');
    progressBar.style.width = '0%';
}
