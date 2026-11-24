"""Local voice detection and transcription shared by streams and clip edits."""
import os


def _prepare_runtime():
    # Set opt-outs before importing either runtime, including outside Docker.
    os.environ['ORT_DISABLE_TELEMETRY'] = '1'
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    import onnxruntime
    onnxruntime.disable_telemetry_events()


def load_whisper_model():
    _prepare_runtime()
    from faster_whisper import WhisperModel

    return WhisperModel(
        os.environ.get('WHISPER_MODEL', 'small'),
        device=os.environ.get('WHISPER_DEVICE', 'cpu'),
        compute_type=os.environ.get('WHISPER_COMPUTE', 'int8'),
        cpu_threads=2,
        num_workers=1,
    )


def detect_voice_intervals(path, min_silence):
    """Return unpadded Silero voice intervals on the selected clip's timeline."""
    _prepare_runtime()
    from faster_whisper.audio import decode_audio
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    rate = 16000
    samples = decode_audio(str(path), sampling_rate=rate)
    # A single Whisper subtitle can span several of these intervals. The editor
    # cuts using the original sample positions and applies its voice margin once.
    # Detect short boundaries first. The editor applies the user's minimum pause
    # to the raw gaps, rather than letting VAD join them before volume/word checks.
    options = VadOptions(min_speech_duration_ms=100,
                         min_silence_duration_ms=min(100, round(1000 * min_silence)),
                         speech_pad_ms=0)
    chunks = get_speech_timestamps(samples, options)
    return [{'start': chunk['start'] / rate, 'end': chunk['end'] / rate} for chunk in chunks]
